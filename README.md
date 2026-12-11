# LC3Tools for VS Code

Edit, assemble, and simulate LC-3 programs in VS Code 1.85 or later. The extension uses an in-process JavaScript assembler and simulator. It has no runtime package dependencies.

## Install and use

1. In VS Code, open Extensions, choose **Install from VSIX…**, and select the packaged extension.
2. Open an .asm, .lc3, or LC-3 text .bin file in VS Code. To open files by double-clicking in your OS file manager, associate the appropriate extension with VS Code. If you use .asm or .bin for other languages, you can override VS Code's language association for those files with **Change Language Mode** or the files.associations setting.
3. Click **Assemble** in the editor title bar. The sibling .obj is replaced only when assembly succeeds. Logs go to **Output → LC3Tools**, and errors also appear in **Problems**. Assembly uses the current editor buffer, including unsaved changes.
4. Click **Open Simulator** to assemble and open the program in an adjacent editor group. Use **LC3Tools: Open Object File…** or **Load New .OBJ File** in the simulator to open compiled files directly. The file picker accepts multiple objects, with the first object's origin serving as the initial PC.

## Editor and simulator

- Assembly supports syntax highlighting, Go to Definition, and the Outline. Type in the instruction position to see instructions and directives, then press **Tab** to accept the highlighted item. In operands, suggestions are limited to the corresponding registers, labels, or values.
- Click **Format LC-3 Assembly** in the editor title bar or use **Format Document**. It aligns labels, opcodes, and operands, normalizes instruction and register case, and preserves comments and quoted strings.
- Text .bin files use one 16-bit binary word per line, with the first word giving the origin.
- Run, pause, step in, over, and out, reset, reload, or randomize the machine. Reset restores the loaded image. Reload reassembles the current source or rereads selected objects.
- Edit values in the register and memory fields and commit with Enter or Tab. Registers and memory show hex and decimal simultaneously. Editing either field updates the same word. The Instruction column shows recognized assembly instructions from the loaded program. A write that changes the word clears its instruction text until Reset or Reload. Use the triangle to set the PC, or use the dot to toggle a breakpoint.
- Use **+ Add table** to keep another memory region visible. Each table scrolls through the entire address space and has its own address, PC button, and controls to move five addresses or one visible page. Follow PC starts unchecked in every table. Address boxes accept hexadecimal addresses or decimal addresses prefixed with #.
- **LC-3 Console** is a VS Code integrated terminal. Programs send output there, and GETC and IN receive input typed there. Ctrl+C in that terminal pauses execution.

Use the gear in the simulator to open LC3Tools settings. **Number View** switches registers and memory between signed and unsigned decimal. **Ignore Privileged Mode** relaxes LC-3 memory access checks while retaining the RTI privilege rule. **Less Strict Assembly** accepts omissions such as a missing .END and reports them as warnings. Simulator and terminal colors follow the active VS Code theme.

The extension targets the [LC3Tools](https://github.com/chiragsakhuja/lc3tools) v1.1 object format and the standard LC-3 instruction set. It implements its own supervisor routines and device timing. Exact supervisor addresses, instruction counts inside traps, and permissive assembler or grader behavior can differ from the desktop application.

## Development

Open this folder in VS Code and press F5 to launch an Extension Development Host. Run the core tests with Node.js 20 or later using **node --test**. Run **pwsh -File scripts/package.ps1** to create the VSIX.

## Releases

Push to `main` to run the tests, package the extension, and publish it to the VS Code Marketplace. The workflow then attaches the same VSIX to a [GitHub release](https://github.com/steveji2021/LC3Tools-VSCode/releases) tagged with its version. GitHub Actions adds its workflow run number to the patch component of `package.json` for the build. With a base version of `0.1.8`, run 1 uses `0.1.9`. Retrying that run uses the same version.

The Marketplace publisher ID is `SteveLabz`. In the [publisher settings](https://marketplace.visualstudio.com/manage), create a Trusted Publishing policy for owner `steveji2021`, repository `LC3Tools-VSCode`, and workflow `publish.yml`. Leave the environment field empty. After setup, use the [Actions tab](https://github.com/steveji2021/LC3Tools-VSCode/actions) to retry an existing run or run the workflow from `main`.
