# License notices in a release

The [notice file](../web/public/THIRD_PARTY_NOTICES.md) starts with the project's [LICENSE](../LICENSE). It includes the license text and attribution shipped with the installed production packages for the browser and server. An installed optional peer can bring its own type declarations. These are listed separately.

## Regenerate or check

Use the repository root with Node.js 24.14 or newer and the pnpm version pinned in `package.json`. Start from a clean, frozen install. Dependency installation needs the packages in the local store or access to the configured registry. The generator itself uses Node built-ins, reads local files, and executes no package code.

```sh
pnpm install --frozen-lockfile
node scripts/licenses.mjs
node scripts/licenses.mjs --check
```

Review and commit the notice file with any changes to dependencies or the project's license. In CI, run only the check after installation. A missing or changed notice must fail the job before packaging. The check compares bytes and never rewrites the file.

The generator starts from production dependencies, follows installed dependencies and peers through pnpm's links, and visits each package location even when several copies have the same name and version. It ignores development-only roots. Missing required packages, conflicting copies, unknown license declarations and unrecognized notice text require review. The lockfile v9 membership check supplements pnpm's frozen installation. It cannot authenticate the contents of an existing installation.

## Check the distributed files

Vite copies the public notice file to `dist/THIRD_PARTY_NOTICES.md`. Keep that file when packaging the client. The Web image should include the full `dist` directory and a separate copy of the project's `LICENSE` at `/app/LICENSE`. The notice file is also available at `/THIRD_PARTY_NOTICES.md` on the running Web service.

```sh
pnpm build
cmp web/public/THIRD_PARTY_NOTICES.md dist/THIRD_PARTY_NOTICES.md
docker run --rm --network none --entrypoint cat "$IMAGE" /app/LICENSE | cmp LICENSE -
docker run --rm --network none --entrypoint cat "$IMAGE" /app/dist/THIRD_PARTY_NOTICES.md | cmp web/public/THIRD_PARTY_NOTICES.md -
```

Set `IMAGE` to an already built, trusted local image tag. Check the final image before publishing it. Retain the notices and copyright files already present in the Node.js and operating system base image. This inventory covers the application dependency graph only. It does not inventory the operating system, Node.js itself, separate database images, development tools, generated apps or assets copied from other sources.

## Attribution details

- The Lucide notice includes the Feather-derived icon list and its separate MIT terms. Checking only the package's ISC declaration would miss them.
- `pg-types@2.2.0` and `pgpass@1.0.5` ship their MIT grants in the final License section of their READMEs. Recheck the location and attribution when either version changes.
- The script checks for recognizable MIT, ISC and BSD text and includes root-level notice files. Review new packages for additional attribution requirements, embedded source, nested notices and separate media licenses. The script cannot resolve legal ambiguity.

## 中文速查

用锁文件安装依赖后，在仓库根目录运行 `node scripts/licenses.mjs --check`。若更新过依赖或项目许可，先用 `node scripts/licenses.mjs` 重新生成并人工核对差异。浏览器和服务端使用同一份声明。发布镜像前应核对镜像里的项目许可及完整声明文件。项目清单只覆盖实际安装的生产依赖和相关声明文件，基础镜像及独立数据库另行核查。
