---
layout: default
---

<p align="center">
    <img src="assets/logo.png" alt="CodeFlow logo" width="200">
</p>

<h1 align="center">CodeFlow</h1>
<p align="center">Visualize a codebase as a graph.</p>

## Problem

Developers new to a large codebase need to reason about it conceptually: what its components are, how they connect, and where a change belongs. However, IDEs show only code as it's written, and AI assistants can take many rounds of prompting to reach a useful answer, which can be hard to revisit or reproduce in the same form. CodeFlow builds a directed graph of the codebase deterministically from its source, giving developers a quick and reproducible visualization of the code.

## User research

In order to get a better understanding of developer needs, we interviewed several people about their thoughts on such a project and how they preferred to explore a codebase. We primarily interviewed college students who were studying computer science or a related field. We also interviewed an industry expert.

### Methods

- **Think-aloud exploration.** In our first few interviews, we asked each participant to explore a codebase that they had never seen for five minutes while thinking out loud. We then asked how they usually learn new code, including how they use AI.

- **Control vs. diagram.** After the fifth interview, we changed our protocol to test how helpful a visualization could actually be. We asked participants to explored one codebase without any visual aid, then a second one with a diagram and explanations like the ones our tool would produce.

### What we learned

- **Diagrams help if they stay uncluttered.** Participants preferred left-to-right layouts, colors and shapes, and short labels. Our expert suggested collapsing extra items (for example, "+4 more") so novices aren't overwhelmed.
> "If you say something, there has to be a reason you said it, but all the extra information doesn't have a reason." - Expert

- **AI is useful, but participants didn't fully trust it.** Participants used AI to explain unfamiliar code, but preferred documentation written by the project's developers, and one disliked the extra files and tokens it used. Our expert wanted the graph built deterministically from the code, with AI only explaining what a program can't, and with every part linked to its code so he could check it.
> "TODO: quote about trusting AI." - Expert

- **Flows matter more than structure.** Participants wanted to see how a key interaction moves through the code, for example as a highlighted path. Our expert called control flow the most important part.
> "TODO: quote about flows." - CS student

- **Beginners and experts need different things.** Beginners want a simple overview. Experts skip familiar patterns and want to trace specific functions.

## Sketches and storyboards

<div class="row">
    <div><img src="assets/sketch-1.jpg" alt="TODO"></div>
    <div><img src="assets/sketch-2.jpg" alt="TODO"></div>
    <div><img src="assets/storyboard-1.jpg" alt="TODO"></div>
</div>

## Parallel prototypes

TODO: what we explored and which assumptions we challenged.

<div class="row">
    <div>
        <img src="assets/proto-a.png" alt="Prototype A">
        <p><strong>A:</strong> TODO</p>
    </div>
    <div class="chosen">
        <img src="assets/proto-b.png" alt="Prototype B">
        <p><strong>B (chosen):</strong> TODO</p>
    </div>
    <div>
        <img src="assets/proto-c.png" alt="Prototype C">
        <p><strong>C:</strong> TODO</p>
    </div>
</div>

**Why we picked B:** TODO. What comparing taught us that building one would not have: TODO.

## Design goals

### 1. Show detail
An overview alone isn't enough to help developers understand a codebase deeply. In our interviews, participants were learned little beyond folder structure from the high-level diagrams.
**In CodeFlow:** folders open in place down to files. Selecting a box lists its links in and out. The flow tool highlights paths between boxes.
**Falls short:** detail stops at files. Users can't trace a single function or variable.

### 2. Don't overwhelm
Participants said a crowded diagram could take as long to read as the file tree.
**In CodeFlow:** folders start closed and show about five children, with a count of the rest. Arrows stay faint until a box is selected. Users can filter arrow types and depth.
**Falls short:** it's still overwhelming at first, with no clear place to start. AI describes arrows and suggests flows, but doesn't explain what the project or each folder does. In the future, we want to add an overview with AI summaries of the top-level parts.

### 3. Be trustworthy
Participants trusted developer-written docs over AI and wanted to verify the diagram against the code.
**In CodeFlow:** the graph is built deterministically from the source. Every link opens the lines it came from. AI is used only for descriptions and flows, and only on request.
**Falls short:** AI descriptions don't link to the code they're based on.

## Demo

<div class="video">
    <iframe src="https://drive.google.com/file/d/14fCXC4Bc-75fa6MSFn21t61xW8TiQRJB/view?usp=sharing" allowfullscreen></iframe>
</div>

## Usability findings

TODO: where people hesitated or got stuck, and why.

## Next steps

- **Overview.** A starting view that shows what the project does and where to begin.
- **More AI explanation.** AI summaries of each folder and file, and answers to questions about the selected box.
- **Function and variable tracing.** Show what leads into a function or variable and what depends on it.
- **More languages.** Add support for languages other than JavaScript and TypeScript.

---

[GitHub repo](https://github.com/ucla-cs188-fall26/ui-codebase-understander)
