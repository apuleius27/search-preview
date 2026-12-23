# Build and test Search Preview Pane

## Build the XPI

Run these commands from the repository root with Python 3.9 or later. The build uses the Python standard library.

```sh
python3 build.py --check
python3 build.py
python3 build.py --check
```

On Windows, use `py -3` in place of `python3`. The first check verifies the downloaded XPI against [SHA256SUMS](../SHA256SUMS) and compares each entry with [src](../src). The build uses fixed ZIP metadata and uncompressed entries. The last check verifies the rebuilt package against the same checksum.

## How it works

The [startup script](../src/start.js) calls the single method in the [Experiment API](../src/schema.json). The [implementation](../src/preview.js) adds a pane to the native Search Messages window. The mail client runs the search.

Selecting one result loads the message through the mail client. Changing the selection invalidates the previous request. The preview prefers formatted HTML when a message provides both HTML and plain text. It rebuilds a limited set of elements and styles and lists attachments separately. Open the original email for images, links and attachment actions.

With **Remember search parameters** enabled, the add-on saves the folder URI, scope, field and operator identifiers, grouping, match mode and pane layout in local profile preferences. It does not serialize the input values. The previous prototype's saved query preference is removed on startup. Reopening the dialog restores the controls without running a search.

## Automated checks

The [Linux](../.github/workflows/linux.yml), [Windows](../.github/workflows/windows.yml) and [macOS](../.github/workflows/mac.yml) workflows test Betterbird 153.9, Thunderbird 153.9 ESR and Thunderbird 164.0a1 Daily (build 20261222103014). Each job verifies the package, checks the client download and runs [the desktop test](../tests/desktop.py) with a fresh offline profile. The macOS workflow covers Intel and Apple silicon.

The test installs the exact XPI and a separate [test extension](../tests/dialog.js) in the temporary profile. It creates two synthetic messages in Local Folders and opens the actual search dialog. The test extension stays outside the product XPI. It sends no email.

The checks cover formatting, highlighting, attachment names, unread state, selection changes, F8, parameter restoration, blank search values, explicit search, Clear and opt-out. The tests exercise controls through the dialog and send a synthetic F8 key event. They do not test physical keyboard layouts or live mail servers.

To run locally, pass the path to the client executable on a desktop with a display. On Linux you can use Xvfb.

```sh
xvfb-run -a -s "-screen 0 1280x980x24 -nolisten tcp" python3 tests/desktop.py /path/to/betterbird
```

On macOS, use the executable inside the app bundle, for example `python3 tests/desktop.py /Applications/Thunderbird.app/Contents/MacOS/thunderbird`. On Windows, run `py -3 tests/desktop.py "C:\Program Files\Mozilla Thunderbird\thunderbird.exe"`.

## Manual check

1. Open **Search Messages**. Search for text in two sample emails, one with attachments and one without.
2. Select a result. Check the highlighted match and the file names. Move to the next result with an arrow key and verify the previous preview clears.
3. Press **F8** twice and drag the divider to resize the pane.
4. Enable **Remember search parameters**, select **Match any**, and add **Subject contains** and **From is** filters. Enter values in both.
5. Close and reopen the search window. Verify there are exactly two rows, both text boxes are empty and the results list is empty. Run another search.
6. Click **Clear**, then reopen the window. Verify the previous setup is gone.
