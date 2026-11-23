# Project Reference

## Purpose

Daily Notes is a local-first daily notebook with an optional desktop window, JSON notebook files, and optional AI text correction and translation.

## Architecture

- **Runtime:** Neutralinojs provides the native desktop window and filesystem dialogs. The same frontend can run as a browser preview with reduced native capabilities.
- **Frontend:** `resources/index.html` loads the CSS and JavaScript modules from `resources/`.
- **Application:** `resources/js/app.js` handles the interface and interactions. `notes.js` validates and groups notes; `file-storage.js` abstracts desktop and browser file operations; `ai-correction.js` handles optional AI requests and response validation.
- **Persistence:** Notebook data is opened and saved as JSON files. AI URL, model, and response format are stored in browser local storage; the API key remains in memory for the current session.
- **Tests:** Node's built-in test runner exercises note handling and AI request/response behavior.

## Conventions and Constraints

- Keep changes focused and preserve existing behavior and data compatibility.
- Validate imported notebook data and AI responses before using them.
- Do not persist API keys or include them in notebook files.
- Project documentation is written in English. Keep the root README concise and put detailed instructions in `docs/USAGE.md`.

## Verified Commands

Use the scripts defined in `package.json`:

```bash
npm run setup
npm start
npm test
npm run build
```
