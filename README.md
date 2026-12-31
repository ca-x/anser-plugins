# Anser Plugins · 雁字客户端官方扩展

这里是 [Anser](https://github.com/ca-x/anser) 的 NSH 客户端扩展源码仓库。原生客户端从 v0.22.2 开始支持安装：**偏好设置 → 关于 → 官方扩展**。先安装一次完整客户端，选中需要的扩展，再安装、检查更新或卸载。

| 扩展 | 用途 |
| --- | --- |
| [statistics](addons/statistics) | 可选收件箱统计，仅接收标记，不接收标题或正文 |
| [blink1](addons/blink1) | 服务器 Blink(1) 设备选择与渠道设置 |
| [lazycat](addons/lazycat) | 懒猫设备列表和多选 |
| [palette](addons/palette) | 渠道颜色选择器 |
| [reader](addons/reader) | Markdown、JSON、正文和分享 |
| [draft](addons/draft) | 草稿预览、听写交互 |
| [questions](addons/questions) | AI 问题表单 |
| [player](addons/player) | 语音播放控件 |

这里是这八个扩展的唯一源码仓库，主仓库不保留源码副本或内置实现。完整客户端预装七个独立签名包，统计按需安装。卸载即停用；受防降级策略限制，重新安装可能需要更高的 build。本机 USB 灯始终内置。这里不分发 Rust 动态库，也不管理 [服务端 Rust 渠道](https://github.com/ca-x/anser/tree/main/anser-plugins)。

## 开发与测试

`addons/<名称>/` 是独立版本单元，含 `nsh.json` 和 TS/TSX 入口。入口默认导出 `activate(api)`，注册宿主 API 1.0 的一个槽位并返回清理函数。扩展不是隔离沙箱，禁止传递会话凭据或通用 API 对象。类型引用相对于[宿主集成路径](https://github.com/ca-x/anser/tree/main/clients/nsh/addons)解析；不会把宿主 Rust 或 TS 实现打入扩展。修改扩展时只提高该项的三段式版本和整数 `build`。

在同级目录检出两个仓库，先在本仓库 `main` 提交要验证的代码。到 `anser` 工作区执行：

```sh
repo=$(realpath ../anser-plugins)
source=$(git -C "$repo" rev-parse refs/heads/main)
work=$(mktemp -d)
git worktree add --detach "$work" HEAD
(
  set -e
  cd "$work"
  nsh test clients/nsh
  python3 .github/scripts/nsh_plugins.py "$repo" --source "$source" --materialize
  nsh check clients/nsh
  nsh test clients/nsh/Extensions.test.tsx
  python3 .github/scripts/nsh_delivery.py plan --mode check --source "$source"
)
git worktree remove --force "$work"
```

在本仓库审查源码与 `tests/` 集成用例再合入 `main`，**无需再到主仓库提交 `plugins.lock`**。主仓库新运行自动选取本仓库 `main` 最新提交，重试沿用同一 SHA。可在 [NSH client](https://github.com/ca-x/anser/actions/workflows/client.yml) 勾选 `plugins_only` 预检。校验和集成测试通过后，正式发布任务在独立环境从该提交签发扩展。平台打包只接收已签名的包，不含扩展源码。推送 `main` 本身不会直接更新已安装的客户端。

## 签发与分发

1. 在 [Anser 发布工作流](https://github.com/ca-x/anser/actions/workflows/nsh-ota.yml) 选择单项或 `extensions`，无需发新客户端。完整宿主首发由版本标签初始化。
2. 本仓库的 [Publish verified NSH extensions](https://github.com/ca-x/anser-plugins/actions/workflows/publish.yml) 每 4 小时检查一次，也可立即手动运行。只读取上游签名数据，核验清单签名、源码归属、版本、地址和包摘要后原子更新 [`nsh-updates`](https://github.com/ca-x/anser-plugins/tree/nsh-updates) 分支。重复运行不会改写历史包。
3. 客户端按 `host-<宿主 build>/<扩展名>/latest.json` 获取更新，再由 NSH 校验包签名、证书范围和 API 兼容性。仓库只保存清单验签公钥，不持有发布私钥，也不需要跨仓库写入凭据。

[宿主 API 与发布策略](https://github.com/ca-x/anser/blob/main/docs/nsh-delivery.md) · [完整客户端下载](https://github.com/ca-x/anser/releases/latest)
