const vscode = require("vscode");
const cp = require("child_process");
const path = require("path");
const fs = require("fs");

// Prefer a project virtualenv interpreter (so `import black` works), else PATH.
function findPython() {
  const folders = vscode.workspace.workspaceFolders || [];
  for (const f of folders) {
    for (const rel of [".venv/bin/python", "venv/bin/python", ".venv/Scripts/python.exe"]) {
      const p = path.join(f.uri.fsPath, rel);
      if (fs.existsSync(p)) return p;
    }
  }
  return "python3";
}

function densify(text, python, script) {
  return new Promise((resolve, reject) => {
    const proc = cp.spawn(python, [script]);
    let out = "";
    let err = "";
    proc.stdout.on("data", (d) => (out += d));
    proc.stderr.on("data", (d) => (err += d));
    proc.on("error", reject);
    proc.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(err || `exit ${code}`))));
    proc.stdin.write(text);
    proc.stdin.end();
  });
}

const SKIP = /(^|\/)(\.venv|venv|env|node_modules|__pycache__|\.git|\.mypy_cache|\.ruff_cache)(\/|$)/;

function activate(context) {
  const script = path.join(context.extensionPath, "densify.py");

  // Command: densify the active editor.
  const cmdDoc = vscode.commands.registerCommand("densify.densifyDocument", async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return vscode.window.showWarningMessage("Densify: no active editor.");
    if (editor.document.languageId !== "python") return vscode.window.showWarningMessage("Densify: active file is not Python.");
    const document = editor.document;
    const text = document.getText();
    try {
      const formatted = await densify(text, findPython(), script);
      if (!formatted || formatted === text) return vscode.window.setStatusBarMessage("Densify: no changes", 2000);
      const full = new vscode.Range(document.positionAt(0), document.positionAt(text.length));
      await editor.edit((b) => b.replace(full, formatted));
      vscode.window.setStatusBarMessage("Densified", 2000);
    } catch (e) {
      vscode.window.showErrorMessage(`Densify failed: ${e.message}`);
    }
  });

  // Command: densify every .py under a folder (from Explorer right-click or palette).
  const cmdFolder = vscode.commands.registerCommand("densify.densifyFolder", async (uri) => {
    // Resolve the target folder: explorer arg, else first workspace folder.
    let folder = uri && uri.fsPath ? uri : null;
    if (!folder) {
      const ws = vscode.workspace.workspaceFolders;
      if (!ws || !ws.length) return vscode.window.showWarningMessage("Densify: no folder to densify.");
      folder = ws[0].uri;
    }
    const python = findPython();
    const pattern = new vscode.RelativePattern(folder, "**/*.py");
    let files = await vscode.workspace.findFiles(pattern);
    files = files.filter((f) => !SKIP.test(f.fsPath));
    if (!files.length) return vscode.window.showInformationMessage("Densify: no Python files found.");

    let changed = 0;
    let failed = 0;
    await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: "Densifying Python files", cancellable: true },
      async (progress, token) => {
        for (let i = 0; i < files.length; i++) {
          if (token.isCancellationRequested) break;
          const f = files[i];
          progress.report({ message: `${i + 1}/${files.length} ${path.basename(f.fsPath)}`, increment: 100 / files.length });
          try {
            const buf = await vscode.workspace.fs.readFile(f);
            const text = Buffer.from(buf).toString("utf8");
            const formatted = await densify(text, python, script);
            if (formatted && formatted !== text) {
              await vscode.workspace.fs.writeFile(f, Buffer.from(formatted, "utf8"));
              changed++;
            }
          } catch (e) {
            failed++;
          }
        }
      }
    );
    vscode.window.showInformationMessage(`Densify: ${changed} of ${files.length} file(s) changed${failed ? `, ${failed} failed` : ""}.`);
  });

  // Also expose the single-file densify as a document formatter.
  const provider = {
    async provideDocumentFormattingEdits(document) {
      const text = document.getText();
      try {
        const formatted = await densify(text, findPython(), script);
        if (!formatted || formatted === text) return [];
        const full = new vscode.Range(document.positionAt(0), document.positionAt(text.length));
        return [vscode.TextEdit.replace(full, formatted)];
      } catch (e) {
        vscode.window.showErrorMessage(`Densify failed: ${e.message}`);
        return [];
      }
    },
  };

  context.subscriptions.push(
    cmdDoc,
    cmdFolder,
    vscode.languages.registerDocumentFormattingEditProvider({ language: "python" }, provider)
  );
}

function deactivate() {}

module.exports = { activate, deactivate };
