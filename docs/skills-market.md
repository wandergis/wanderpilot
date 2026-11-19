# 从 skills.sh 搜索与安装技能

技能页顶部有「已安装 / skills.sh」两个来源。搜索命中后可以直接装进应用
profile，或当前项目的 `.pi/skills`，装完立即出现在同一个列表里，不需要重启。

## 数据来源

- 搜索用 `https://www.skills.sh/api/search?q=…`。这是站点自身使用的公开 JSON
  接口，不需要登录；文档里的 `/api/v1/*` 需要 Vercel OIDC，桌面应用拿不到。
- 搜索结果只有名字、来源仓库和安装量，没有 description。详情接口同样要求
  OIDC，因此不额外请求。
- 安装不经过 skills.sh 的 CLI，也不写 `~/.agents`、`~/.codex` 等外部目录。

## 安装流程

1. 校验来源是 `owner/repo`。其他来源（例如 `uizze.sh` 这类 well-known 站点）
   会显示「来源暂不支持」，不提供安装按钮。
2. 从 `https://codeload.github.com/{owner}/{repo}/tar.gz/HEAD` 下载仓库归档，
   失败时依次回退 `main` / `master`；归档上限 60 MB。
3. 解包前校验每个条目都不是绝对路径、也不含 `..`；解包后递归查找 `SKILL.md`。
4. 用 slug、显示名、目录名和 frontmatter 的 `name` 做归一化匹配；仓库里只有
   一个技能时允许直接命中，否则报错并列出候选目录。
5. 拒绝包含符号链接的技能目录，然后整目录复制到目标根：
   - Profile：`<appData>/agent/skills/<slug>`
   - 项目：`<cwd>/.pi/skills/<slug>`
   - 目标目录已被其他技能占用时改用 `<slug>-<owner>-<repo>`（仍冲突再加序号），
     因此不同仓库的同名技能可以并存。
6. 同一个 skills.sh 条目不会重复安装；其他技能已占用的目录也不会被覆盖，
   避免把用户手改过的技能冲掉。
7. Pi 按 `SKILL.md` 的 `name` 去重，同名技能只会保留先加载的一个。因此发生重名时
   安装会同时把 frontmatter 的 `name` 改成同一个唯一值，例如第二个 `pdf` 会变成
   `pdf-openai-skills`，对应的 slash command 是 `/skill:pdf-openai-skills`。
8. 安装后对所有活动会话调用 `reloadSkills()`，刷新 Pi 资源加载器。

技能只是提示词与文件资产，导入过程不执行任何代码。

## 更新与卸载

本应用安装的技能会登记在 `<appData>/skills-market/registry.json`，记录 skills.sh
唯一 id、来源仓库、slug、目标、安装时间与归档 ETag。只有登记过的技能才显示
「更新 / 卸载」按钮，
用户自己放进 profile 或 `.pi/skills` 的技能不会被误删。

「已安装」按 skills.sh 的唯一 id 判定，而不是显示名或 slug；旧登记项没有 id 时
才回退到「来源仓库 + slug」。因此装了 `anthropics/skills` 的 `pdf`，不会把
`openai/skills` 的同名 `pdf` 也标成已安装。

- **检查更新**：按来源仓库去重，对 codeload 的 `tar.gz/HEAD` 发一次 HEAD 请求比较
  ETag。ETag 与安装时不同就标记该仓库下的技能「有新版本」。
- **覆盖更新**：先下载并解包到临时目录，再把新目录复制成 staging，旧的技能目录
  先改名为 backup，最后原子替换；任一步失败会回滚，不会留下半个技能。
  更新会沿用登记时的技能名，避免上游改名导致 `/skill:` 命令漂移。
- **卸载**：两次点击确认后删除目录并清除登记。允许删除的路径只限应用 profile 的
  `agent/skills` 与当前或最近工作区的 `.pi/skills`。
- 工作区被删除后，登记项会在下次读取时自动清理，不显示幽灵条目。

## 局限

- 搜索接口没有官方版本承诺，站点改动时可能失效；失败会显示错误而不是静默。
- 不校验签名、校验和、许可证或 skills.sh 的审计结果。
- 只支持 GitHub 来源；well-known 技能需要后续补 `.well-known` 解析。
- 更新检查是「仓库级」的：同一仓库里任一技能变化会让该仓库下的技能都显示可更新；
  覆盖时只替换当前技能目录。
- 覆盖更新不保留本地修改，确认框会明确提示会覆盖。
- 搜索结果按安装量排序，不做语义重排。
