# Publishing Cerera on GitHub

## Source repository

Publish the project root, including `Cerera/`, `ReportEditor/`, `assets/`,
`scripts/` and `.github/`. The README banner is stored at `assets/cererabanner.png`.
The `.gitignore` rules exclude dependencies, builds, profiles, local exports and keys.
Keep the root `LICENSE` file, lock files and bundled font licenses in the repository.

1. Create an empty GitHub repository without automatically generated files.
2. At the project root, review the files to be published:

   ```sh
   git status --short
   git diff --cached --stat
   ```

   `.gitignore` does not exclude files already added to the index. If a private file
   is already tracked, remove it from the index only with `git rm --cached -- "path"`.
   Review document and asset contents before the first publication as well.

3. If you downloaded a ZIP and the folder has no `.git` directory, run `git init -b main`.
   Then stage the source files and create a commit:

   ```sh
   git add .
   git diff --cached --stat
   git commit -m "Prepare Cerera for GitHub"
   ```

4. Replace `OWNER/REPOSITORY` below with your repository address and push the branch:

   ```sh
   git remote add origin https://github.com/OWNER/REPOSITORY.git
   git push -u origin main
   ```

   If `origin` is already configured, check it with `git remote -v` first.

## Packaged releases

1. Wait for **Actions → Cerera desktop builds** to finish successfully for your commit.
2. Download the Artifacts for the required platforms and extract the outer GitHub Actions ZIP archives.
3. Open **Releases → Draft a new release**, choose a tag and describe the changes.
4. Attach the Windows installer, Linux packages and macOS disk images from the artifacts.
   For Linux/macOS, also attach the `Cerera-ReportEditor-*` component packages.
   Archive the entire portable Windows build, including `resources/`.
5. Publish the release. Include check results, architectures and signing limitations.

Distribute build files through Releases and keep source files in Git. The current
workflow creates artifacts and does not publish releases automatically. CI derives
the project URL for Linux packages from the current GitHub repository.

Cerera uses the MIT License in the root `LICENSE` file. Preserve its copyright
and permission notice when distributing the code. Bundled fonts and third-party
dependencies retain their own licenses.
