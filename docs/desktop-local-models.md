# Desktop local models

Local mode looks for Ollama at `http://127.0.0.1:11434`. The desktop app does
not bundle Ollama and does not include an installer.

## Detection

On the local settings screen the shell asks that address for `/api/version`
and `/api/tags`. A successful answer is shown with the version. If nothing
answers, the screen says Ollama was not found and tells you to install it
yourself from `https://ollama.com/download`.

The check does not call a cloud provider when Ollama is missing.

## Models

Installed model names come from Ollama. The picker lists only those names.
Chat and the cheaper route list models that report completion. Vision and
transcription list models that report those capabilities.

If Ollama is running and the model list is empty, the screen says so. Pull the
model with Ollama yourself, then check again. The app does not download a
model, and it does not fill an empty list with a cloud model.

Saving a name that is not installed is refused.

## Capability probe

Probe asks Ollama `/api/show` for the chosen chat model and reports chat,
vision, tools, and transcription. It does not start a download and it does
not send a completion.

Choices are stored in `local-models.json` beside the desktop config. They are
not written into the connection file.

## Limits

This repository does not ship an Ollama binary. A machine with no Ollama
shows the install explanation. A machine with Ollama and no pulled model
shows the empty-list explanation. Neither case selects a hosted model.
