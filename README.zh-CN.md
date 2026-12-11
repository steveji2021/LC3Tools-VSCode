<p align="center">
  <a href="README.md">English</a> · <strong>简体中文</strong>
</p>

<p align="center">
  <img src="media/icon.png" alt="LC3Tools 扩展图标" width="128">
</p>

<h1 align="center">LC3Tools for VS Code</h1>

<p align="center">在 VS Code 中编写 LC-3 程序，并使用内置汇编器和模拟器完成汇编与调试。</p>

<p align="center">
  <a href="#安装"><img src="https://img.shields.io/badge/VS%20Code-1.85%2B-46A6F4?style=flat-square&amp;labelColor=252B3D" alt="需要 VS Code 1.85 或更高版本"></a>
  <a href="https://marketplace.visualstudio.com/items?itemName=SteveLabz.lc3tools-vscode"><img src="https://img.shields.io/badge/Marketplace-Install-46A6F4?style=flat-square&amp;labelColor=252B3D" alt="从 VS Code 扩展市场安装"></a>
  <a href="https://github.com/steveji2021/LC3Tools-VSCode/releases/latest"><img src="https://img.shields.io/github/v/release/steveji2021/LC3Tools-VSCode?style=flat-square&amp;label=VSIX&amp;labelColor=252B3D&amp;color=46A6F4" alt="下载最新 VSIX"></a>
</p>

<p align="center">
  <a href="#安装">安装</a> ·
  <a href="#快速入门">快速入门</a> ·
  <a href="#功能">功能</a>
</p>

## 安装

需要 **VS Code 1.85 或更高版本**。

### 从 VS Code 扩展市场安装

打开 VS Code 的**扩展**面板，搜索 `@id:SteveLabz.lc3tools-vscode`，点击**安装**。也可以打开[扩展市场页面](https://marketplace.visualstudio.com/items?itemName=SteveLabz.lc3tools-vscode)进行安装。

### 从 VSIX 文件安装

在 [GitHub 最新发布页](https://github.com/steveji2021/LC3Tools-VSCode/releases/latest)的 **Assets** 下下载 `.vsix` 文件。打开 VS Code 的**扩展**面板，在右上角 **…** 菜单中选择**从 VSIX 安装…**（**Install from VSIX…**），然后选择下载的文件。

## 快速入门

1. 打开 `.asm`、`.lc3` 或 LC-3 文本格式的 `.bin` 文件。如果 VS Code 识别错了语言，使用**更改语言模式**，或配置 `files.associations`。
2. 点击编辑器工具栏的 **Assemble**，在源文件所在目录生成 `.obj`。汇编器读取当前编辑器内容，包括尚未保存的修改，且只在汇编成功后替换目标文件。日志在 **输出 → LC3Tools** 中查看，错误在**问题**面板中查看。
3. 点击 **Open Simulator**，汇编程序并在编辑器旁打开模拟器。要直接加载已生成的目标文件，使用 **LC3Tools: Open Object File…** 或模拟器内的 **Load New .OBJ File**。同时加载多个目标文件时，初始程序计数器取第一个文件的起始地址。

## 功能

| 模块    | 支持的操作                                                          |
| ----- | -------------------------------------------------------------- |
| 汇编编辑器 | 语法高亮、转到定义、查看大纲，以及补全指令、伪指令和操作数。                                 |
| 代码格式化 | 通过**格式化文档**或 **Format LC-3 Assembly** 对齐标签、指令和操作数。             |
| 模拟器   | 运行、暂停、单步进入、单步跳过、单步跳出、设置断点，以及编辑寄存器和内存。                          |
| 控制台   | 在 VS Code 集成终端中的 **LC-3 Console** 查看程序输出，为 `GETC` 和 `IN` 提供输入。 |

### 编辑与汇编

在指令位置输入时会显示指令和伪指令建议，按 **Tab** 即可补全。在操作数位置，只建议该位置适用的寄存器、标签或数值。格式化会统一指令和寄存器的大小写，并保留注释和带引号的字符串。

文本格式的 `.bin` 文件每行包含一个 16 位二进制字，第一行表示起始地址。

### 调试与查看状态

**Reset** 恢复载入时的程序映像。**Reload** 重新汇编当前源文件，或重新读取所选的目标文件。模拟器也支持随机化机器状态。

- 寄存器和内存同时显示十六进制与十进制。修改任一栏后按 **Enter** 或 **Tab** 确认。修改指令字会清除该行的反汇编文本，直到执行 **Reset** 或 **Reload**。
- 在内存表中，点击三角形设置程序计数器，点击圆点切换断点。使用 **+ Add table** 可同时查看另一片内存区域。每张表都能浏览完整地址空间，有独立的地址栏和 **PC** 按钮，并支持每次移动五个地址或一页。可输入十六进制地址，或在十进制地址前加 `#`。**Follow PC** 默认关闭。
- 在 **LC-3 Console** 中按 **Ctrl+C** 可暂停执行。

## 模拟器设置

点击模拟器内的齿轮打开 LC3Tools 设置。

| 设置                         | 作用                              |
| -------------------------- | ------------------------------- |
| **Number View**            | 切换寄存器和内存的有符号或无符号十进制显示。          |
| **Ignore Privileged Mode** | 放宽 LC-3 的内存访问检查，保留 `RTI` 的特权规则。 |
| **Less Strict Assembly**   | 将缺少 `.END` 等情况报告为警告。            |

模拟器与终端配色跟随 VS Code 当前主题。

## 兼容性

LC3Tools for VS Code 面向标准 LC-3 指令集，并兼容 [LC3Tools](https://github.com/chiragsakhuja/lc3tools) v1.1 的目标文件格式。扩展独立实现了系统例程和设备时序。系统例程地址、陷阱例程执行的指令数，以及宽松模式下汇编器或评分器的行为，可能与桌面版有所差异。

<details>
<summary><strong>开发</strong></summary>

在 VS Code 中打开项目，按 **F5** 启动扩展开发宿主。运行测试需要 Node.js 20 或更高版本。

```sh
node --test
```

使用 PowerShell 构建本地 VSIX。

```powershell
pwsh -File scripts/package.ps1
```

</details>
