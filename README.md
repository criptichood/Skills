# Skills

Skills written for these projects live in this folder. Cursor reads them through the junction at `%USERPROFILE%\.cursor\skills`.

## What gets pushed

The folders here that you wrote (`blog_pipeline`, `booking_flow`, `chat_widget`, `create-pin`, `estimator`, `gemini_voice`, `nextjs_hardening`, `pin`, `production_audit`, `run_progress`) are the repository. They are instructions, scripts, and templates. `pin` and `create-pin` are the Idea Board slash commands. They call an Idea Board MCP connection and can move to their own repository later.

`brag` and `unslop` are not ones you wrote. Brag is installed from [latent-spaces/brag](https://github.com/latent-spaces/brag) and carries music and sound effects. Unslop is installed from [heydamir/unslop](https://github.com/heydamir/unslop) (CC BY 4.0, Damir Sokolovsky) and carries reference images. The five `sendio-*` skills are installed from [send-io/agent-skills](https://github.com/send-io/agent-skills). All of these are listed in `.gitignore` and in `third-party.json`. A later skill that brings images, templates, or other large files is handled the same way.

## Another computer

Clone this repository to `Documents\projects\skills`, then restore the heavy skills:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\install-third-party.ps1
```

The script links `%USERPROFILE%\.cursor\skills` to this folder when that link is missing, then installs each entry in `third-party.json`. The downloaded files stay on this machine.

Launch videos made with `/brag` go in `Documents\projects\brag-runs\<project>`, not inside the app repository.
