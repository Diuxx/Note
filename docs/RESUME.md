# Development Summary

## Overview

Daily Notes is a local-first notebook built with a static HTML/CSS/JavaScript frontend and Neutralinojs for desktop capabilities.

## Main Components

- `resources/index.html` is the application entry point.
- `resources/js/app.js` coordinates the UI, note editing, menus, settings, and window behavior.
- `resources/js/notes.js` creates, groups, serializes, and validates notes and notebooks.
- `resources/js/file-storage.js` wraps native Neutralino file dialogs and browser file APIs.
- `resources/js/ai-correction.js` builds and validates optional OpenAI-compatible correction and translation requests.
- `resources/css/app.css` contains the interface and window styling.
- `tests/` contains Node.js tests for notebook and AI behavior.

## Important Data Rules

- Exports use notebook format version 2; version 1 notebooks remain importable.
- Tasks require a boolean `completed` value and are supported in version 2.
- AI configuration persists the endpoint, model, and response format only. The API key remains in memory for the session.
- AI features send the requested text to the configured provider and require network access.

## Commands

See `package.json`: `npm run setup`, `npm start`, `npm test`, and `npm run build`.
