<img src="src/icon.svg" width="72" alt="">

# Search Preview Pane for Betterbird and Thunderbird

**Preview emails below the results in the Search Messages window.** Open it with **Ctrl+Shift+F** on Linux and Windows or **⌘⇧F** on macOS. Select a result to see the message, highlighted matches and attachment details. Use **↑** and **↓** to move between messages.

[Download version 1.0.1 (XPI)](./search-preview-pane-1.0.1.xpi?raw=true) · [Review permissions](#why-full-access) · [Build and test](docs/TESTING.md)

Tested on Betterbird 153.9, Thunderbird 153.9 ESR and Thunderbird 164.0a1 Daily. We also tested Thunderbird 162 on Linux.

<details>
<summary>How to install from GitHub</summary>

1. Download the XPI file above.
2. Open **Add-ons and Themes** in Betterbird or Thunderbird.
3. Click the gear icon, choose **Install Add-on From File…** and select the XPI.
4. Review the permissions and confirm. Close and reopen **Search Messages**.

</details>

## How to use it

| Action | How |
| --- | --- |
| Open **Search Messages** | **Ctrl+Shift+F** on Linux and Windows, **⌘⇧F** on macOS |
| Preview a message | Run a search and click a result. Use **↑** and **↓** to change messages. |
| Show or hide the pane | Press **F8** or click **Preview**. |
| Resize the pane | Drag the divider above the preview. |
| Reuse search settings | Check **Remember search parameters** (off by default) to keep your filters and layout. Search terms stay blank. |
| Open an attachment | Open the original message. The preview lists file names and sizes. |

![Betterbird showing the selected email with a highlighted search term, a formatted table and two attachments](docs/preview.png)

## Remember search parameters

Check **Remember search parameters** to reuse your folder, filter fields, operators, matching rules and preview layout. For example, **Subject contains invoice** reopens as **Subject contains** with an empty text box. Enter your next search and click **Search** when ready.

This option is off by default. **Clear** resets the saved setup. Uncheck the option to stop saving it.

## Why full access?

Search Preview Pane uses an [Experiment API](https://developer.thunderbird.net/add-ons/mailextensions/experiments) to follow the selection in the built-in Search Messages window and add the reading pane. This grants unrestricted access to your mail client and computer. Install it only if you trust the code.

The preview shows plain text and a subset of HTML formatting. Images, scripts and clickable links are omitted. The add-on has no analytics or upload service. If you enable remembered parameters, it stores settings in your mail profile, including the folder location. It leaves out the values you typed.

[Source code](src) · [How it works](docs/TESTING.md#how-it-works) · [Desktop test results](https://github.com/apuleius27/search-preview-pane/actions)

## Issues & Questions

Post issues or questions on [GitHub Issues](https://github.com/apuleius27/search-preview-pane/issues).
