import * as ts from 'typescript';
import { AliasConfig } from './aliases';
import { resolveImport } from './resolve';
import { Collector } from './syntax';

// how files share values: what each name in a file is set to, and what each file exports, kept simple enough to
// follow a name across files once every file is read, like Config back to the object lib/config.ts exports, or
// app.api.router back to the router in app/api/index.js

// what a name, export or property is set to
export type Expr =
    | { kind: 'name'; name: string } // a variable in the same file
    | { kind: 'module'; path: string } // require('./x'), or import * as x from './x'
    | { kind: 'member'; of: Expr; name: string } // a property of something, like require('./x').router
    | { kind: 'call'; callee: string } // made by calling a function, like express.Router()
    | { kind: 'other' }; // anything else, which can't be followed

// what one file's names are set to and what it exports
export interface FoundModule {
    bindings: Record<string, Expr>; // what each name was set to, by name; names are kept per file, not per function
    exports: Record<string, Expr>; // what each export is, by name; the whole-module export is 'default'
}

/**
 * Makes a collector for what a file's names are set to and what it exports, in both CommonJS (require,
 * module.exports, exports.x) and ES module (import, export) style.
 * @returns The collector.
 */
export function moduleCollector(): Collector<FoundModule> {
    const found: FoundModule = { bindings: {}, exports: {} };

    function enter(node: ts.Node): void {
        // const router = express.Router(), const api = require('./api'), const { router } = require('./x')
        if (ts.isVariableDeclaration(node) && node.initializer !== undefined) {
            if (ts.isIdentifier(node.name)) {
                found.bindings[node.name.text] = exprOf(node.initializer);
            } else if (ts.isObjectBindingPattern(node.name)) {
                const from = exprOf(node.initializer);
                for (const element of node.name.elements) {
                    if (ts.isIdentifier(element.name)) {
                        const property = element.propertyName !== undefined && ts.isIdentifier(element.propertyName)
                            ? element.propertyName.text
                            : element.name.text;
                        found.bindings[element.name.text] = { kind: 'member', of: from, name: property };
                    }
                }
            }
        }

        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && node.importClause !== undefined) {
            visitImport(node.importClause, node.moduleSpecifier.text);
        }

        if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
            visitAssignment(node.left, node.right);
        }

        // export default router
        if (ts.isExportAssignment(node)) {
            found.exports['default'] = exprOf(node.expression);
        }

        // export const router = ..., export { router }
        if (ts.isVariableStatement(node) && hasExportKeyword(node)) {
            for (const declaration of node.declarationList.declarations) {
                if (ts.isIdentifier(declaration.name)) {
                    found.exports[declaration.name.text] = { kind: 'name', name: declaration.name.text };
                }
            }
        }
        if (ts.isExportDeclaration(node) && node.moduleSpecifier === undefined && node.exportClause !== undefined
            && ts.isNamedExports(node.exportClause)) {
            for (const element of node.exportClause.elements) {
                const local = element.propertyName !== undefined ? element.propertyName.text : element.name.text;
                found.exports[element.name.text] = { kind: 'name', name: local };
            }
        }
    }

    function visitImport(clause: ts.ImportClause, path: string): void {
        const module: Expr = { kind: 'module', path: path };
        if (clause.name !== undefined) {
            found.bindings[clause.name.text] = { kind: 'member', of: module, name: 'default' };
        }
        const named = clause.namedBindings;
        if (named !== undefined && ts.isNamespaceImport(named)) {
            found.bindings[named.name.text] = module;
        } else if (named !== undefined) {
            for (const element of named.elements) {
                const exported = element.propertyName !== undefined ? element.propertyName.text : element.name.text;
                found.bindings[element.name.text] = { kind: 'member', of: module, name: exported };
            }
        }
    }

    // module.exports = { router }, module.exports = router, exports.router = router
    function visitAssignment(left: ts.Expression, right: ts.Expression): void {
        if (isModuleExports(left)) {
            if (ts.isObjectLiteralExpression(right)) {
                for (const property of right.properties) {
                    if (ts.isShorthandPropertyAssignment(property)) {
                        found.exports[property.name.text] = { kind: 'name', name: property.name.text };
                    } else if (ts.isPropertyAssignment(property) && ts.isIdentifier(property.name)) {
                        found.exports[property.name.text] = exprOf(property.initializer);
                    }
                }
            } else {
                found.exports['default'] = exprOf(right);
            }
        } else if (ts.isPropertyAccessExpression(left) && (isModuleExports(left.expression) || isIdentifierNamed(left.expression, 'exports'))) {
            found.exports[left.name.text] = exprOf(right);
        }
    }

    return {
        enter: enter,
        leave: function leave(): void {
            // names are kept per file, so nothing changes on the way out
        },
        finish: function finish(): FoundModule {
            return found;
        },
    };
}

/**
 * Describes an expression simply enough to follow it across files later.
 * @param expression The expression.
 * @returns A name, a module, a property of something, a call, or other.
 */
export function exprOf(expression: ts.Expression): Expr {
    if (ts.isIdentifier(expression)) {
        return { kind: 'name', name: expression.text };
    }
    if (ts.isPropertyAccessExpression(expression)) {
        return { kind: 'member', of: exprOf(expression.expression), name: expression.name.text };
    }
    if (ts.isCallExpression(expression)) {
        const first = expression.arguments[0];
        if (isIdentifierNamed(expression.expression, 'require') && first !== undefined && ts.isStringLiteral(first)) {
            return { kind: 'module', path: first.text };
        }
        if (ts.isIdentifier(expression.expression)) {
            return { kind: 'call', callee: expression.expression.text };
        }
        if (ts.isPropertyAccessExpression(expression.expression)) {
            return { kind: 'call', callee: expression.expression.name.text };
        }
    }
    if (ts.isNewExpression(expression) && ts.isIdentifier(expression.expression)) {
        return { kind: 'call', callee: expression.expression.text };
    }
    if (ts.isParenthesizedExpression(expression)) {
        return exprOf(expression.expression);
    }
    return { kind: 'other' };
}

/**
 * Checks whether an expression is a plain name.
 * @param expression The expression.
 * @param name The name.
 * @returns True if it's exactly that name.
 */
function isIdentifierNamed(expression: ts.Expression, name: string): boolean {
    return ts.isIdentifier(expression) && expression.text === name;
}

/**
 * Checks whether an expression is module.exports.
 * @param expression The expression.
 * @returns True if it is.
 */
function isModuleExports(expression: ts.Expression): boolean {
    return ts.isPropertyAccessExpression(expression) && isIdentifierNamed(expression.expression, 'module')
        && expression.name.text === 'exports';
}

/**
 * Checks whether a statement starts with export.
 * @param statement The statement.
 * @returns True if it's exported.
 */
function hasExportKeyword(statement: ts.VariableStatement): boolean {
    return (statement.modifiers ?? []).some(function isExport(modifier: ts.ModifierLike): boolean {
        return modifier.kind === ts.SyntaxKind.ExportKeyword;
    });
}

// where following an expression ends: a name defined in some file, a whole module, or something that can't be followed
export type Followed =
    | { kind: 'local'; file: string; name: string }
    | { kind: 'module'; file: string }
    | { kind: 'unknown' };

// follows names, properties and modules across files, once every file is read
export interface Follower {
    follow(file: string, expr: Expr): Followed;
    followExport(file: string, name: string): Followed;
}

/**
 * Makes a follower for every file's names and exports: it follows a name through requires, imports and exports to the
 * file and name it's really defined as, like Config to config in lib/config.ts.
 * @param modulesByFile Every code file's names and exports.
 * @param files Every file in the repo, for working out which file an import means.
 * @param aliases The import aliases from the repo's tsconfig and jsconfig files.
 * @param isEnd Names to stop at, even if they're set to something that could be followed further, like a router
 *   that's been given routes in its own file.
 * @returns The follower.
 */
export function makeFollower(modulesByFile: Map<string, FoundModule>, files: Set<string>, aliases: AliasConfig[] = [],
    isEnd: (file: string, name: string) => boolean = function never(): boolean {
        return false;
    }): Follower {
    // a step at a time, never more than a few files deep, so names that refer to each other can't go on forever
    function follow(file: string, expr: Expr, depth: number): Followed {
        const found = modulesByFile.get(file);
        if (found === undefined || depth > 20) {
            return { kind: 'unknown' };
        }
        if (expr.kind === 'name') {
            const binding = found.bindings[expr.name];
            const followable = binding !== undefined && (binding.kind === 'name' || binding.kind === 'module' || binding.kind === 'member');
            if (isEnd(file, expr.name) || !followable) {
                return { kind: 'local', file: file, name: expr.name };
            }
            return follow(file, binding, depth + 1);
        }
        if (expr.kind === 'module') {
            const target = resolveImport(expr.path, file, files, aliases);
            return target === undefined ? { kind: 'unknown' } : { kind: 'module', file: target };
        }
        if (expr.kind === 'member') {
            const of = follow(file, expr.of, depth + 1);
            return of.kind === 'module' ? followExport(of.file, expr.name, depth + 1) : { kind: 'unknown' };
        }
        return { kind: 'unknown' };
    }

    // an export of a file, like router in module.exports = { router }
    function followExport(file: string, name: string, depth: number): Followed {
        const exported = modulesByFile.get(file)?.exports[name];
        return exported === undefined ? { kind: 'unknown' } : follow(file, exported, depth);
    }

    return {
        follow: function followFrom(file: string, expr: Expr): Followed {
            return follow(file, expr, 0);
        },
        followExport: function followExportOf(file: string, name: string): Followed {
            return followExport(file, name, 0);
        },
    };
}
