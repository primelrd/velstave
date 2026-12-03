# Isolated Windows installer and extension migration test

This test installs two separately named **test builds**, upgrades between them,
opens `.velstave` and legacy `.slatewave` files through Windows ShellExecute,
checks registration and repair, then uninstalls. Never give it a production
installer. Run it in a disposable Windows account or VM when available.

The runner refuses either extension when it already has a class registration in
HKCU or HKLM, or a Windows `UserChoice`. It also refuses existing test profiles,
test ProgIDs, test Apps entries and an existing destination app folder. It checks
the installers' product metadata before changing anything. It cannot verify an
installer's entire contents: review both build configurations first.

## Test build configuration

Build the current source twice, using the same isolated app ID, for example
`org.velstave.extension-installtest`. This checks installer upgrade and extension
transition; a current-source baseline does not prove compatibility with every
historical binary. Packaged-app tests separately cover legacy project contents.

| Setting | Baseline | Updated build |
| --- | --- | --- |
| Product, shortcut and uninstall name | Velstave Legacy Extension Install Test | Velstave Extension Install Test |
| Version | 0.1.0-beta.0 | Current beta version |
| File extensions | slatewave | velstave and slatewave |
| ProgID (`fileAssociations[].name`) | Velstave.ExtensionTest.Legacy | Velstave.ExtensionTest.Project |
| `extraMetadata.legacyDataFolder` | Baseline product name | Baseline product name |

Set `extraMetadata.name` and `extraMetadata.productName` to the corresponding
test identity. Use separate output folders, disable `runAfterFinish`, disable
elevation, and enable per-user installation. Use a test-specific NSIS include
that cleans up only these test ProgIDs and extension defaults. **Do not reuse the
production NSIS include**, which manages production ProgIDs. Test shortcuts may
be enabled; their names must be isolated as above.

After `npm run build:studio`, package each configuration with:

```powershell
npx electron-builder --win --publish never --config <reviewed-test-config.json>
```

## Fixtures and execution

Create a new dedicated test folder with a `My Projects - Cafe 東京` subfolder:

- `Song One.slatewave`: a synthetic valid project named "Song One";
- `Cafe - Nandu 東京.velstave`: a synthetic valid project named "Cafe - Nandu 東京";
- `Broken.velstave`: invalid project bytes.

Never use a musician's existing files as fixtures. The runner records SHA-256
hashes and requires every fixture to remain byte-for-byte unchanged. It retains
the fixture files and isolated profile after uninstall. To repeat the run, use
fresh test identities and a fresh folder; it does not erase earlier profiles.

```powershell
powershell -ExecutionPolicy Bypass -File scripts/windows-install-test/install-test.ps1 `
  -OldInstaller <baseline-test-installer> `
  -NewInstaller <updated-test-installer> `
  -Base <new-test-folder>
```

The default test identities match the table. `-OldName`, `-NewName`,
`-OldProgId`, `-NewProgId`, `-ProjectsFolder` and `-UnicodeProject` allow reviewed
configurations with fresh isolated identities.

The runner checks installation location, one Apps entry, both default extension
registrations and Open With ProgIDs, quoted open command, project icon, migrated
recent projects, Unicode double-click opening, single-window second opening,
invalid file refusal, repair, uninstall cleanup and fixture preservation.
It snapshots Explorer's extension caches, removes only the test entries it adds,
and checks that the original values are restored. An unexpected cache change
fails the run and is retained for review; unrelated registrations are not erased.

Results are written to `result.json`; the pre-test cache snapshot is saved as
`before.clixml`. Keep these files private because they can contain local paths or
the names of other installed programs. A successful automated ShellExecute test
does not replace checking the interactive Open With "Always" chooser or a clean
computer manually.
