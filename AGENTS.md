# AGENTS.md

Rules and boundaries for AI agents working in this repository.

## Core Rules

1. **Local OpenVINO Only**: All LLM inference must run locally using OpenVINO GenAI.
2. **No Cloud APIs or API Keys**: Do not add cloud LLM integrations, external API calls, API keys, or secrets.
3. **One Task at a Time**: Focus strictly on the single assigned task per turn/change. Do not bundle unrelated changes.
4. **Explain Every Change**: Clearly explain what was changed, which files were modified, and why.

## Folder Ownership & Boundaries

- `backend/` — Owned by **Roushan**.
- `frontend/` and `docs/` — Owned by **Sagnik**.

**Strict Rule**: Never edit the other person's folder. Only modify files in the folder(s) belonging to the person you are working for (or shared root files only when explicitly instructed).
