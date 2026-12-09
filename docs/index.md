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

We interviewed seven people about how they explore unfamiliar codebases. Six were college students in computer science or a related field, and one was an expert software engineer with a background in HCI.

### Methods

- **Think-aloud exploration.** In our first five interviews, each participant explored a codebase they had never seen for five minutes while thinking out loud. We then asked how they usually learn new code, including how they use AI.

- **Control vs. diagram.** After the fifth interview, we changed our protocol to test how much a diagram helps. Participants explored the first codebase on its own, then a second one with a diagram like the ones our tool would make.

### What we learned

- **Diagrams help if they stay uncluttered.** Participants preferred left-to-right layouts, colors and shapes, short labels, and fewer nodes on the screen at a time.
> "This extra information is what is called visual noise... If you say something, then there's a reason you said it, because otherwise you wouldn't have said it." - Expert

- **Participants used AI but didn't fully trust it.** Participants asked AI to explain unfamiliar code, but they trusted documentation from the project's developers more. Our expert recommended that AI only be used for semantic descriptions and also wanted graph components linked to the code for easy verification.
> "I just don't trust it enough to give me 100% accurate information. If there's documentation from the person who actually created the codebase, then I'm probably going to look at that first." - CS student

- **Participants cared more about flows than structure.** Participants wanted to see how a key interaction moves through the code, for example as a highlighted path.
> "If you wanted a request to add an internship application, maybe you can show which nodes it goes through... just to show how it's actually used." - CS student

- **Beginners and experts wanted different things.** Beginners wanted a simple overview. Experts wanted to skip patterns they already knew and trace the functions specific to this codebase.

## Sketches and storyboards

<div class="row">
    <div style="flex: 0.99">
        <img src="assets/sketch1.jpg" alt="Early layout sketch: frontend and backend boxes with arrows from a function and a fetch call, and a panel with a collapsible frontend folder">
        <p>An early brainstorm of the app. We haven't built this view yet, but it could become part of an overview feature.</p>
    </div>
    <div style="flex: 1.28">
        <img src="assets/sketch2.jpeg" alt="Target audience sketch comparing an undergrad CS student with a professional developer">
        <p>Our personas. Our main persona is an undergrad CS student who is new to large codebases. The professional developer is a second, more experienced user.</p>
    </div>
</div>

<img src="assets/storyboard.jpeg" alt="Storyboard of a CS student stuck on an unfamiliar repo for homework who finds CodeFlow, turns the assignment in on time, and shows it to friends">
<p>A scenario for the student persona. Setup: the student starts college and gets a homework assignment on an unfamiliar repo. Confrontation: they can't understand the repo before the deadline, then find CodeFlow. Resolution: they turn the homework in on time and show CodeFlow to friends.</p>

## Parallel prototypes

We tried three ways to show just the arrows connected to a given box.

<div class="row">
    <div>
        <img src="assets/proto-a.png" alt="Flow tool in Reaches mode, listing the 6 boxes saved.ts reaches in 1 step">
        <p><strong>A: Reach from one box.</strong> In the flow tool's Reaches mode, the user picks a From box and a number of steps. The graph highlights every box it reaches within those steps, following outgoing arrows only.</p>
    </div>
    <div>
        <img src="assets/proto-b.png" alt="Flow tool in Between mode, showing a path from saved.ts to state.ts">
        <p><strong>B: Paths between two boxes.</strong> In Between mode, the user picks a From box and a To box. It lists the paths between them, and clicking one highlights it on the graph.</p>
    </div>
    <div>
        <img src="assets/proto-c.png" alt="Details sidebar for saved.ts, listing what it imports and what imports it">
        <p><strong>C: Links in the sidebar.</strong> When a box is clicked, the details sidebar lists every box at depth 1 in either direction. The lists are grouped by arrow type, like Imports and Imported by. Clicking an entry opens the code behind that arrow.</p>
    </div>
</div>

We showed the versions to two people and watched how they used them.

- **A** took more clicks than C to see a box's links at depth 1, and its output cluttered up the flow tool.
- **B** was one person's favorite.
- **C** helped one person check which files would be affected by editing a type. They found them all at a glance and started with the ones that had the most arrows.

We kept all three. C is the quickest way to see a box's links at depth 1 in both directions, because the sidebar opens when a box is clicked. A only follows outgoing arrows, but it can go to any depth. B shows how two specific boxes connect.

After testing A and C, we learned that it's better to build on parts of the UI people already know than to add new tools they have to learn.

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
    <iframe src="https://drive.google.com/file/d/1cw3f9hPk29GAzKu-bVoE5UsMt0In08oN/preview" title="CodeFlow demo video" allowfullscreen></iframe>
</div>

## Usability findings

We ran cognitive walkthroughs with two people.

- **AI gave no feedback.** Neither person could find how to start a new AI flow. Nothing showed that it was loading, and when AI flows or arrow descriptions failed, it didn't say why.
- **Too many arrows.** Arrows overlapped and all showed at once. One person wanted to see only the boxes they were working on.
- **Hard to get around.** It took a lot of scrolling to reach a box in a big graph, and there was no way to shrink parts of it.

To address these, we want to show when AI is loading and explain its errors, as well as add a focus mode that hides the folders the user isn't working on.

## Next steps

- **Overview.** Introduce an overview panel that says what the project does and where to begin.
- **More AI explanation.** Provide AI summaries of each folder and file and a chat for questions about a selected component.
- **Better AI support.** Add more AI settings to the toolbar. Tell users to connect an agent when they open a feature that needs AI. Make AI load faster and show when it's still loading.
- **Simpler graph.** Add more ways to hide or collapse parts of the graph, such as hiding folders the user isn't working on.
- **Function and variable tracing.** Extend box and flow functionality to include functions and variables.
- **More languages.** Add support for languages beyond JavaScript and TypeScript.
