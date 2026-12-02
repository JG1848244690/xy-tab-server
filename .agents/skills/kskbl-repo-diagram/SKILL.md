---
name: kskbl-repo-diagram
description: Analyze a local repository and give the user an editable architecture or request-flow diagram that opens directly in the KSKBL draw.io editor. Use when asked to explain a codebase with a diagram or to produce a KSKBL draw.io link.
---

# Create a repository diagram

1. Read the project's entry points, module boundaries, and deployment or data-flow configuration. Trace the main calls the user asked about. Label uncertain relationships as inferred.
2. Write a Mermaid `flowchart LR` or `flowchart TD` with short, quoted node labels and directional edges. Group related modules with subgraphs when it helps. Use meaningful edge labels such as HTTP, queue, or SQL. Keep the diagram focused enough to read at a glance. Include relative source paths in the accompanying explanation when useful.
3. Run the bundled script with Node.js 22 or later. Resolve `scripts/diagram-link.mjs` relative to this skill, even when the repository being analyzed is elsewhere.

   ```sh
   node /path/to/kskbl-repo-diagram/scripts/diagram-link.mjs --title "Repository architecture" diagram.mmd
   ```

   To avoid a temporary file, pass UTF-8 Mermaid on stdin and omit the file argument. For an existing `.drawio` or `.xml` file, the script detects the format from the extension. Use `--base-url http://127.0.0.1:19274` for a locally running editor.
4. Return the entire URL printed by the script as the target of a clickable Markdown link. Keep the part after `#` intact. If the script reports that the link is too large, split the graph into an overview and focused detail diagrams.

The link contains the diagram data. Include only information appropriate to share with anyone who receives the link. Omit credentials, private configuration values, and unnecessary source code.
