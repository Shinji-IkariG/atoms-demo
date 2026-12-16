# Atoms Demo

[GitHub](https://github.com/Shinji-IkariG/atoms-demo) · [English README](https://github.com/Shinji-IkariG/atoms-demo/blob/main/README.md) · [简体中文](https://github.com/Shinji-IkariG/atoms-demo/blob/main/README.zh-CN.md) · [MIT license](https://github.com/Shinji-IkariG/atoms-demo/blob/main/LICENSE)

Try three interactive apps with sample data, or create an empty copy of any of six examples. Edit the code, save a version and restore earlier code in your browser. The interface is in Chinese. No model credentials are required. For AI generation, use the [source setup](https://github.com/Shinji-IkariG/atoms-demo/blob/main/README.md#quick-start) with your own credentials.

## Run on Linux or macOS

Use Git, Bash 3.2+ and local Docker Desktop or Docker Engine with Compose v2 supporting `up --wait`. Use a non-root account with access to the local Docker socket. The first run needs network access.

```bash
git clone https://github.com/Shinji-IkariG/atoms-demo.git &&
cd atoms-demo &&
./scripts/try-image.sh
```

The [launcher](https://github.com/Shinji-IkariG/atoms-demo/blob/main/scripts/try-image.sh) uses [Compose](https://github.com/Shinji-IkariG/atoms-demo/blob/main/compose.image.yaml) to run `ikarishinji/atoms-demo` with PostgreSQL 17. Only the web port is published, on loopback. Open the printed address, normally [127.0.0.1:15173](http://127.0.0.1:15173/).

Choose **保存为项目** → **创建并打开** to keep sample data and saved changes. Choose **空白副本** (or **全部示例** in earlier images) for empty copies. Keep the same browser cookies to reopen projects. [Editing walkthrough](https://github.com/Shinji-IkariG/atoms-demo/blob/main/docs/creator-walkthrough.en.md)

## Keep your workspace

- On first use, set `PORT` for a different port or `ATOMS_IMAGE_TAG` to pin a published tag (`sha-` plus 12 lowercase hexadecimal digits). The default tag is `latest`.
- Pause with `./scripts/try-image.sh stop`. Run the original launch command in the same directory with the same settings to resume. Restarting keeps existing containers.
- Keep `.local/pg-password` and the matching database volume. The launcher checks the original directory for the fixed `atoms-demo-image` project. Use the launcher for all operations. Another clone cannot take over that volume.

[Port changes, upgrades and troubleshooting (Chinese)](https://github.com/Shinji-IkariG/atoms-demo/blob/main/docs/try-image.md)
