# Usage Guide

## Requirements and Setup

Install Node.js and npm. The initial Neutralino setup requires internet access to obtain the desktop binaries and client library.

```bash
npm install
npm run setup
npm start
```

`npm start` launches the application through Neutralino. A browser preview is also available, but native window controls and some file operations are desktop-only.

## Using the Notebook

- Type a note and press **Enter** to add it. Use **Shift + Enter** for a line break.
- Choose text, code, or task from the draft's context menu. Code notes can also be assigned a language.
- Start a draft with `/task` or `/tache` to switch it to a task. Completed tasks can be checked or unchecked.
- Double-click a note to edit it. Use its context menu to change its priority or type, copy it, or delete it.
- Use the notebook menu to open, save, or save as a JSON notebook.
- **Ctrl/Cmd + S** saves; **Ctrl/Cmd + Shift + S** saves as; **Ctrl/Cmd + O** opens a notebook.

Changes are not saved automatically. The application marks unsaved changes and asks for confirmation before discarding them.

## Notebook Files

Notebooks are JSON files. The application imports versions 1 and 2 and writes version 2. Version 1 notebooks are upgraded to version 2 when next saved. Tasks in version 2 include a boolean `completed` field.

## Optional AI Features

Open **Settings** from the notebook menu and configure an OpenAI Chat Completions-compatible endpoint and model. The endpoint must use HTTPS, except that HTTP is allowed for localhost. The provider must allow requests from the application through CORS. Choose strict JSON schema or JSON mode according to provider support.

The API key is held in memory only for the current session; the endpoint, model, and response format are stored locally. Only the text submitted for correction or translation is sent to the configured provider. AI features require network access.

Enter a command at the start of a new text note:

| Action | French command | English command |
| --- | --- | --- |
| Correct text | `/corrige your text` | `/correct your text` |
| Translate text | `/traduit:language your text` | `/translate:language your text` |

Correction output includes the corrected text and a list of changes. Translation creates a note containing the translated text only. Each request is limited to 2,000 input characters and 768 output tokens, can be cancelled, and times out after 30 seconds. On failure, the draft is preserved.

## Development

```bash
npm test
npm run build
```

The tests use simulated API responses. Validate native builds on each target operating system; browser preview does not provide native window controls or resizing.
