---
layout: default
---

<p align="center">
    <img src="assets/logo.svg" alt="CodeFlow logo" width="240">
</p>

<h1 align="center">CodeFlow</h1>
<p align="center">A VS Code extension that draws a codebase as a graph.</p>
<p align="center"><a href="https://github.com/ucla-cs188-fall26/ui-codebase-understander">GitHub repo</a></p>

## Problem

Developers new to a large codebase need to reason about it conceptually: what its components are, how they connect, and where a change belongs. However, IDEs show only code as it's written, and AI assistants can take many rounds of prompting to reach a useful answer, which can be hard to revisit or reproduce in the same form. CodeFlow builds a directed graph of the codebase deterministically from its source, giving developers a quick and reproducible visualization of the code.

## User research

We interviewed seven people about how they explore unfamiliar codebases: six college students studying computer science or a related field and one expert software engineer with a background in HCI.

### Methods

- **Think-aloud exploration.** In our first five interviews, each participant explored a codebase they had never seen for five minutes while thinking out loud. We then asked how they usually learn new code, including how they use AI.

- **Control vs. diagram.** After the fifth interview, we changed our protocol to test how much a diagram helps. Participants explored one codebase on its own, then a second one with a diagram like the ones our tool would make.

### What we learned

- **Diagrams help if they stay uncluttered.** Participants preferred left-to-right layouts, colors and shapes, short labels, and fewer nodes on the screen at a time.
> "This extra information is what is called visual noise... If you say something, then there's a reason you said it, because otherwise you wouldn't have said it." - Expert

- **AI is useful, but participants didn't fully trust it.** Participants used AI to explain unfamiliar code but preferred documentation written by the project's developers. Our expert wanted the graph built deterministically from the code, with AI only explaining what a program can't, and every part linked to its code so he could check it.
> "I just don't trust it enough to give me 100% accurate information. If there's documentation from the person who actually created the codebase, then I'm probably going to look at that first." - CS student

- **Flows matter more than structure.** Participants wanted to see how a key interaction moves through the code, for example as a highlighted path.
> "If you wanted a request to add an internship application, maybe you can show which nodes it goes through... just to show how it's actually used." - CS student

- **Beginners and experts need different things.** Beginners want a simple overview, whereas experts want to skip familiar patterns and trace specific functions unique to the codebase.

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
    <div>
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
An overview alone isn't enough to help users get a deep understanding of the codebase. Users should be able to go more in detail into a specific part of the codebase.
- **Implemented.** Folders open in place down to files. Selecting a box lists its links in and out, and the flow tool highlights paths between boxes.
- **To improve.** Detail stops at files. Users can't trace a single function or variable.

### 2. Don't overwhelm
The user interface shouldn't be too overwhelming, and the level of detail presented should be appropriate for what the user is currently intending to look at. A crowded diagram could take as long to read as the file tree and code.
- **Implemented.** Folders start closed and show about five children, with a count of the rest. Arrows stay faint until a box is selected, and users can filter arrow types and depth.
- **To improve.** It's still overwhelming at first, with no clear place to start. AI describes arrows and suggests flows, but doesn't explain what the project or each folder does.

### 3. Be trustworthy
The graph should be generated as predictably as possible, and claims in the graph should be easily verifiable in the code.
- **Implemented.** The graph is built deterministically from the source, and every link opens the lines it came from. AI is used only for descriptions and flows, and only on request.
- **To improve.** AI descriptions don't link to the code they're based on, so they can't be checked the same way.

## Demo

<div class="video">
    <iframe src="https://drive.google.com/file/d/14fCXC4Bc-75fa6MSFn21t61xW8TiQRJB/preview" title="CodeFlow demo video" allowfullscreen></iframe>
</div>

## Usability findings

TODO: where people hesitated or got stuck and why.

## Next steps

- **Overview.** Introduce an overview panel that says what the project does and where to begin.
- **More AI explanation.** Provide AI summaries of each folder and file and a chat for questions about a selected component.
- **Function and variable tracing.** Extend box and flow functionality to include functions and variables.
- **More languages.** Add support for languages beyond JavaScript and TypeScript.
