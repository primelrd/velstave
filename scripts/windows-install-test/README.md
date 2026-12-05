# Isolated Windows installer test

This test installs a separately named **test build**, opens `.velstave` projects
through Windows ShellExecute, checks registration and repair, then uninstalls.
Run it in a disposable Windows account or VM. Never supply a production installer.

The runner refuses an existing `.velstave` class registration in HKCU or HKLM,
a Windows `UserChoice`, an existing test profile, test ProgID, Apps entry or
installation folder. It checks installer product metadata before changing anything.
Review the test build configuration as well: metadata alone cannot verify its contents.

## Test build configuration

Build the current source with this isolated identity:

| Setting | Test value |
| --- | --- |
| App ID | `org.velstave.extension-installtest` |
| Product, shortcut and uninstall name | `Velstave Extension Install Test` |
| File extension | `velstave` |
| ProgID (`fileAssociations[].name`) | `Velstave.ExtensionTest.Project` |

Set `extraMetadata.name` and `extraMetadata.productName` to the test product name.
Use a separate output folder, disable `runAfterFinish`, disable elevation and
enable per-user installation. Use a test-specific NSIS include that clears only
the test ProgID and extension default. The production include manages the
production ProgID and must not be used by this test build. Any shortcuts must
also use the isolated test name.

After `npm run build:studio`, package the reviewed configuration:

```powershell
npx electron-builder --win --publish never --config <reviewed-test-config.json>
```

## Fixtures and execution

Create a new dedicated test folder with a `My Projects - Cafe 東京` subfolder:

- `Song One.velstave`: a synthetic valid project named "Song One";
- `Cafe - Nandu 東京.velstave`: a synthetic valid project named "Cafe - Nandu 東京";
- `Broken.velstave`: invalid project bytes.

Use synthetic fixtures. The runner records SHA-256 hashes and requires every
fixture to remain unchanged. It retains the fixture files and isolated profile
after uninstall. Use a fresh test name and folder for another run.

```powershell
powershell -ExecutionPolicy Bypass -File scripts/windows-install-test/install-test.ps1 `
  -Installer <test-installer> `
  -Base <new-test-folder>
```

`-TestName`, `-ProgId`, `-ProjectsFolder` and `-UnicodeProject` support reviewed
configurations with fresh isolated identities.

Checks cover the installation folder, one Apps entry, default association,
Open With ProgID, quoted open command, project icon, Unicode double-click
opening, one studio window, invalid-file refusal, repair, uninstall cleanup and
fixture preservation. Explorer extension caches are snapshotted before the run;
cleanup removes only test entries and checks that original values are restored.
Unexpected changes fail the run and remain available for review.

Results are written to `result.json` and the pre-test cache snapshot to
`before.clixml`. Keep those results private because they contain local paths.
Automated ShellExecute checks do not replace manual review of the interactive
Open With chooser and the installer on a clean computer.
