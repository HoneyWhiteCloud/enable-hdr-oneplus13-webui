**其他语言：[English](README.md)**

# ColorOS HDR 白名单管理器（Material Design 3 WebUI）

本模块为 OnePlus 13／ColorOS 15、16 的下列系统显示配置文件增量注入用户选择的应用包名，从而向目标应用暴露 HDR／Dolby Vision 与 UIR 提亮能力：

- `/my_product/vendor/etc/multimedia_display_feature_config.xml`
- `/my_product/vendor/etc/multimedia_display_uir_config.xml`

模块不修改只读分区，也不会清空 `HdrGeneric` 白名单强制开启全局 HDR。若当前系统原生存在空的 `HdrGeneric` 白名单（代表系统已开启全局 HDR），模块会自动识别并保留该原生状态。

## v2.1.0 更新重点

- **Material Design 3 WebUI 全面重构**：
  - 完整 MD3 色彩令牌系统：支持**跟随系统／浅色／深色**模式、四套精选种子主题色（靛蓝、翡翠、琥珀、樱粉）及 WebUI X **Monet 动态取色**，首屏同步注入主题零闪白。
  - **零闪烁键值复用列表**：采用 DOM 节点池与单监听器事件委托，搜索、切换筛选芯片（`全部`／`已启用`／`系统内置`）及后台解析应用名时应用图标全程零重绘、零闪烁。
  - **系统内置白名单透视与系统应用开关**：自动解析 ColorOS 原厂备份并在卡片上标注 `内置 HDR`／`内置 UIR`；新增「显示系统应用」按需加载开关（方便查找预装的 YouTube、Google 相册等系统应用）。
  - **控制中心抽屉与导入／导出**：底部弹出式 MD3 控制中心整合运行状态四宫格、挂载策略单选卡、维护操作与诊断日志；支持将白名单一键导出至 `/sdcard/Download/hdr-oneplus13-apps.json` 或剪贴板导入恢复，批量操作附带 Snackbar **撤销**功能。
  - 移除在部分 Android WebView 中不兼容的原生 `window.confirm()`，全面替换为 MD3 模态确认对话框。
- **冷启动与开机挂载性能优化**：
  - `hdrctl.sh` 新增 `webui-init` 聚合接口与批量 Base64 日志缓冲，将 WebUI 启动时的十余次串行 Shell 调用压缩为单次并行初始化。
  - `hdrctl.sh` 包名解析、去重与差集计算重构为单遍 POSIX `awk` 处理，消除百余款应用时的千次子进程派生开销，并新增 XML 注释剥离以防注释节点误导结构识别。
  - 新增跨平台构建脚本 `scripts/build-module.ps1` 与 `scripts/build-module.sh`，自动运行测试并生成强制 LF 换行符的可刷入模块包。

## 历史版本摘要

- **v2.0.4**：适配 WebUI X v438 `$packageManager.getApplicationIcon(..., 0, 0)` 的 `FileInputInterfaceStream.readChunk()` 直读与视口主动扫描；对齐 ReSukiSU v35077 Action 单次 `printf` 原子清屏。
- **v2.0.1 – v2.0.3**：重构有限并发应用名称管线、Base64 隔离 Shell 写入、挂载归属校验与干净升级迁移机制。

## 挂载与 XML 兼容机制

- 根据实际 XML 结构自动识别 `HdrGeneric/supportApp`、旧版 `HdrVision`／`OplusDolbyVision/application` 或 UIR `app_list`，不盲信系统版本号。
- 每次启动校验系统原始 XML 哈希；OTA 更新改变原档后自动刷新干净备份并重新合成用户列表。
- 挂载策略：
  - **自动选择（默认）**：仅在检测到支持 `my_product` 自定义分区的 Hybrid／Magic 类元模块时交由元模块托管，否则使用精准 Bind 挂载。
  - **元模块优先**：将生成的 XML 放入模块 `my_product/vendor/etc` 目录交由元模块挂载；`post-mount` 阶段校验未生效时自动回退 Bind 挂载。
  - **强制 Bind**：直接在 `init` 挂载命名空间精准挂载两个文件，适合官方 `meta-overlayfs`、Mountify 或无元模块环境。

## 使用与构建

1. 使用 Magisk（配合 [WebUI-X-Portable](https://github.com/MMRLApp/WebUI-X-Portable)）、KernelSU 或 APatch 刷入模块并重启。
2. 打开模块 WebUI 勾选需要启用 HDR／UIR 的应用（实时自动保存）。
3. 重启手机完整生效，或点击顶部 **「立即套用」** 先行测试。

本地打包刷机 ZIP：

```powershell
# Windows PowerShell
pwsh -File scripts/build-module.ps1
```

```bash
# Linux / macOS / Git Bash
bash scripts/build-module.sh
```

## 排错

打开 WebUI → 控制中心 → **「挂载诊断与日志」**，或在终端执行：

```sh
su -c /data/adb/modules/enable-hdr-oneplus13-webui/action.sh status
```

重点检查 `featureScheme`、`uirScheme`、`effectiveMode` 与 `*Effective` 字段。若 OTA 后怀疑备份过旧，可执行「下次开机重抓原档」并重启。

## 鸣谢

- [TrickyAddonModule](https://github.com/KOWX712/Tricky-Addon-Update-Target-List)：早期 WebUI 参考
- [enable-hdr-oneplus13](https://github.com/oxford232/enable-hdr-oneplus13)：最初项目
