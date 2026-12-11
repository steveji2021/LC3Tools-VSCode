<p align="center">
  <strong>English</strong> · <a href="./README.zh-CN.md">简体中文</a>
</p>

<!-- github-icon:start -->

<p align="center">
  <img src="media/icon.png" alt="LC3Tools extension icon" width="128">
</p>
<!-- github-icon:end -->

<h1 align="center">LC3Tools for VS Code</h1>

<p align="center">Write, assemble, and debug LC-3 programs with a built-in assembler and simulator.</p>

<p align="center">
  <a href="#installation"><img src="https://img.shields.io/badge/VS%20Code-1.85%2B-46A6F4?style=flat-square&amp;labelColor=252B3D" alt="Requires VS Code 1.85 or later"></a>
  <a href="https://marketplace.visualstudio.com/items?itemName=SteveLabz.lc3tools-vscode"><img src="https://img.shields.io/badge/Marketplace-Install-46A6F4?style=flat-square&amp;labelColor=252B3D" alt="Install from VS Code Marketplace"></a>
  <a href="https://github.com/steveji2021/LC3Tools-VSCode/releases/latest"><img src="https://img.shields.io/github/v/release/steveji2021/LC3Tools-VSCode?style=flat-square&amp;label=VSIX&amp;labelColor=252B3D&amp;color=46A6F4" alt="Download the latest VSIX"></a>
</p>

<p align="center">
  <a href="#installation">Installation</a> ·
  <a href="#quick-start">Quick Start</a> ·
  <a href="#features">Features</a>
</p>

## Installation

Requires **VS Code 1.85 or later**.

### From VS Code Marketplace

Open **Extensions**, search for `@id:SteveLabz.lc3tools-vscode`, and select **Install**. You can also open the [Marketplace listing](https://marketplace.visualstudio.com/items?itemName=SteveLabz.lc3tools-vscode).

### From a VSIX file

Download the `.vsix` file under **Assets** on the [latest GitHub release](https://github.com/steveji2021/LC3Tools-VSCode/releases/latest). In VS Code, open **Extensions**, choose **Install from VSIX…** from the **…** menu, and select the downloaded file.

## Quick Start

1. Open an `.asm`, `.lc3`, or LC-3 text `.bin` file. If VS Code selects the wrong language, use **Change Language Mode** or configure `files.associations`.
2. Select **Assemble** in the editor toolbar to write an `.obj` file alongside the source. The assembler reads the current editor buffer, including unsaved changes, and replaces the object file only after successful assembly. See **Output → LC3Tools** for logs and **Problems** for errors.
3. Select **Open Simulator** to assemble the program and open the simulator beside the editor. To load existing objects, use **LC3Tools: Open Object File…** or **Load New .OBJ File** in the simulator. When loading several objects, the first file sets the initial program counter.

## Features

| Area            | What you can do                                                                                                       |
| --------------- | --------------------------------------------------------------------------------------------------------------------- |
| Assembly editor | Highlight syntax, navigate with **Go to Definition** and **Outline**, and complete opcodes, directives, and operands. |
| Formatting      | Align labels, opcodes, and operands with **Format Document** or **Format LC-3 Assembly**.                             |
| Simulator       | Run, pause, step in, over, or out, set breakpoints, and edit registers and memory.                                    |
| Console         | Read program output and enter input for `GETC` and `IN` from the integrated **LC-3 Console**.                         |

### Editing and assembling

Type in the instruction position to see opcodes and directives, then press **Tab** to accept a suggestion. In operand positions, suggestions are limited to the relevant registers, labels, or values. The formatter normalizes instruction and register case and preserves comments and quoted strings.

Text `.bin` files contain one 16-bit binary word per line. The first word is the origin.

### Debugging and inspecting state

**Reset** restores the loaded program image. **Reload** reassembles the current source or rereads the selected object files. The simulator can also randomize machine state.

- Registers and memory show hexadecimal and decimal values side by side. Edit either value and press **Enter** or **Tab** to commit. Editing an instruction word clears its disassembly until **Reset** or **Reload**.
- In a memory table, use the triangle to set the program counter or the dot to toggle a breakpoint. Use **+ Add table** to inspect another region independently. Each table covers the entire address space, has its own address field and **PC** button, and moves by five addresses or one visible page. Enter a hexadecimal address or a decimal address prefixed with `#`. **Follow PC** starts unchecked.
- Press **Ctrl+C** in **LC-3 Console** to pause execution.

## Simulator Settings

Use the gear in the simulator to open LC3Tools settings.

| Setting                    | Behavior                                                                         |
| -------------------------- | -------------------------------------------------------------------------------- |
| **Number View**            | Switches register and memory displays between signed and unsigned decimal.       |
| **Ignore Privileged Mode** | Relaxes LC-3 memory access checks while preserving the privilege rule for `RTI`. |
| **Less Strict Assembly**   | Reports omissions such as a missing `.END` as warnings.                          |

Simulator and terminal colors follow the active VS Code theme.

## Compatibility

LC3Tools for VS Code targets the standard LC-3 instruction set and the [LC3Tools](https://github.com/chiragsakhuja/lc3tools) v1.1 object format. The extension implements its own supervisor routines and device timing. Supervisor routine addresses, instruction counts inside traps, and assembler or grader behavior in permissive modes can differ from the desktop application.

<details>
<summary><strong>Development</strong></summary>

Open the project in VS Code and press **F5** to launch an Extension Development Host. Use Node.js 20 or later to run the tests.

```sh
node --test
```

Use PowerShell to build a local VSIX.

```powershell
pwsh -File scripts/package.ps1
```

</details>
