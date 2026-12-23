// Runs in the disposable test profile only. The packaged XPI is a separate add-on.
var { ExtensionCommon } = ChromeUtils.importESModule(
  "resource://gre/modules/ExtensionCommon.sys.mjs",
);
var { MailServices } = ChromeUtils.importESModule("resource:///modules/MailServices.sys.mjs");

const pref = "extensions.search-preview-prototype.";
const file = (name) => PathUtils.join(PathUtils.profileDir, name);
const rich = [
  'Content-Type: multipart/mixed; boundary="files"',
  "",
  "--files",
  'Content-Type: multipart/alternative; boundary="body"',
  "",
  "--body",
  "Content-Type: text/plain; charset=UTF-8",
  "",
  "Plain fallback only",
  "--body",
  "Content-Type: text/html; charset=UTF-8",
  "",
  "<html><head><style>body{display:none}</style></head><body>",
  '<p style="color:#275da2;font-size:18px;font-weight:bold">Design review</p>',
  "<p>The <strong>project proposal</strong> is ready. Please check the attached files before our meeting.</p>",
  '<table style="border-collapse:collapse"><tr><td style="padding:6px 12px;background-color:#e8eff9"><b>Thursday</b></td><td style="padding:6px 12px;background-color:#f1f5fa">10 am &ndash; 11 am</td></tr></table>',
  '<img src="https://example.invalid/test"><script>document.title="unexpected"</script></body></html>',
  "--body--",
  "--files",
  'Content-Type: application/pdf; name="Proposal.pdf"',
  'Content-Disposition: attachment; filename="Proposal.pdf"',
  "Content-Transfer-Encoding: base64",
  "",
  "JVBERi0xLjQK",
  "--files",
  'Content-Type: application/zip; name="Designs.zip"',
  'Content-Disposition: attachment; filename="Designs.zip"',
  "Content-Transfer-Encoding: base64",
  "",
  "UEsFBgAAAAAAAAAAAAAAAAAAAAAAAA==",
  "--files--",
  "",
].join("\r\n");

function seed(root) {
  root.createSubfolder("Sample", null);
  const folder = root.getChildNamed("Sample");
  const plain =
    "Content-Type: text/plain; charset=utf-8\r\n\r\nThe project review is on Thursday at 10 am.";
  for (const [i, subject, content] of [
    [1, "Project timeline", plain],
    [2, "Project notes", rich],
  ]) {
    folder
      .QueryInterface(Ci.nsIMsgLocalMailFolder)
      .addMessage(
        [
          "From: Alex Morgan <alex@example.com>",
          "To: Sam <sam@example.com>",
          "Subject: " + subject,
          "Message-ID: <sample" + i + "@example.com>",
          "Date: Wed, 01 Jan 2025 09:0" + i + ":00 +0000",
          "MIME-Version: 1.0",
          content,
          "",
          "",
        ].join("\r\n"),
      );
  }
  return folder;
}

async function exercise(passed) {
  function check(condition, name) {
    if (!condition) throw new Error("Failed check: " + name);
    passed.push(name);
  }
  const main = Services.wm.getMostRecentWindow("mail:3pane");
  const wait = (ms) => new Promise((resolve) => main.setTimeout(resolve, ms));
  async function until(test, name) {
    for (let i = 0; i < 160; i++) {
      if (test()) return;
      await wait(75);
    }
    throw new Error("Timed out waiting for " + name);
  }
  await until(
    () => MailServices.accounts.getAccount("account1")?.incomingServer,
    "local account",
  );
  // Extension startup runs concurrently with the opening of the three-pane window.
  await until(
    () =>
      main.document.readyState === "complete" &&
      !Services.prefs.prefHasUserValue(pref + "lastSearch"),
    "Search Preview Pane startup",
  );
  await wait(1000);
  const root = MailServices.accounts.getAccount("account1").incomingServer.rootFolder;
  const folder = seed(root);
  await wait(400);
  let w;
  const el = (id) => w.document.getElementById(id);
  const values = () => [...w.document.querySelectorAll("search-value input")];
  const saved = () => Services.prefs.getStringPref(pref + "parameters", "");
  const toggle = () => w.dispatchEvent(new w.KeyboardEvent("keydown", { key: "F8" }));
  function type(index, text) {
    const field = values()[index];
    field.value = text;
    field.dispatchEvent(new w.Event("input", { bubbles: true }));
  }
  async function open(where) {
    main.openSearchDialog(where);
    await until(() => {
      w = Services.wm.getMostRecentWindow("mailnews:search");
      return w && !w.closed && w.document.readyState === "complete";
    }, "Search Messages window");
    w.resizeTo(1080, 880);
    await until(() => el("sp-remember") && w.gSearchTerms?.length, "search dialog");
    await wait(350);
  }
  async function reopen() {
    w.close();
    await until(() => w.closed, "window close");
    await wait(200);
    await open(root);
  }

  await open(folder);
  check(!Services.prefs.prefHasUserValue(pref + "lastSearch"), "remove the old saved query");
  check(!el("sp-remember").checked, "remembering is opt-in");
  const all = !!el("checkSearchAllFolders");
  if (all) el("checkSearchAllFolders").click();
  el("sp-remember").click();
  type(0, "project");
  w.onSearch();
  const tree = el("threadTree");
  await until(() => tree.view?.rowCount === 2, "two search results");
  const first =
    w.gFolderDisplay.view.dbView.getMsgHdrAt(0).mime2DecodedSubject === "Project notes" ? 0 : 1;
  tree.focus();
  function select(index) {
    if (tree.localName === "tree-view") tree.selectedIndex = index;
    else tree.view.selection.select(index);
  }
  select(first);
  await until(() => el("sp-body").querySelector("table"), "HTML message");
  check(
    el("sp-body").querySelector("strong") &&
      !el("sp-body").textContent.includes("Plain fallback"),
    "formatted HTML over fallback text",
  );
  check(
    !el("sp-body").querySelector("img,script,style,[src],[href]"),
    "no active or remote elements in sample",
  );
  check(
    el("sp-title").querySelector("mark") && el("sp-body").querySelector("mark"),
    "highlight in subject and body",
  );
  check(
    ["Proposal.pdf", "Designs.zip"].every((name) => el("sp-files").textContent.includes(name)),
    "both attachment names",
  );
  check(
    [...el("sp-files").querySelectorAll("span")].filter(chip => chip.textContent.includes(" · ")).length === 2,
    "both attachment sizes",
  );
  await wait(300);
  await IOUtils.writeUTF8(file("ready"), "ok");
  await wait(900);
  select(1 - first);
  await until(
    () => el("sp-body").textContent.includes("Thursday at 10 am"),
    "plain text message",
  );
  check(
    !el("sp-files").textContent && !el("sp-body").querySelector("table"),
    "clear old content on selection change",
  );
  check(folder.getNumUnread(false) === 2, "both messages stay unread");
  toggle();
  check(el("sp-pane").hidden && !el("sp-body").textContent, "F8 hides and clears the pane");
  toggle();
  await until(
    () => el("sp-body").textContent.includes("Thursday at 10 am"),
    "F8 restores preview",
  );

  el("booleanAndGroup").querySelector('radio[value="or"]').click();
  w.onMore(null);
  w.gSearchTerms[1].obj.searchattribute.value = Ci.nsMsgSearchAttrib.Sender;
  w.gSearchTerms[1].obj.searchoperator.value = Ci.nsMsgSearchOp.Is;
  type(1, "private-value@example.invalid");
  el("sp-pane").style.height = "229px";
  await reopen();
  check(
    saved() && !/project|private-value/i.test(saved()),
    "preferences exclude both search values",
  );
  check(
    values().length === 2 && values().every((field) => field.value === ""),
    "two empty inputs after reopening",
  );
  check(
    el("booleanAndGroup").value === "or" && w.gCurrentFolder.URI === folder.URI,
    "restore Match any and folder",
  );
  check(el("threadTree").view.rowCount === 0, "no automatic search");
  check(Math.abs(parseInt(el("sp-pane").style.height, 10) - 229) < 3, "restore preview height");
  if (all) {
    check(el("checkSearchAllFolders").checked, "restore all mail accounts");
    el("checkSearchAllFolders").click();
  }
  if (el("checkSearchSubFolders").checked) el("checkSearchSubFolders").click();
  type(0, "project");
  type(1, "unrelated@example.invalid");
  // Thunderbird omits a blank Subject when building the actual query.
  const terms = w.getSearchTerms();
  check(
    terms[0].attrib === Ci.nsMsgSearchAttrib.Subject &&
      terms[0].op === Ci.nsMsgSearchOp.Contains &&
      terms[1].attrib === Ci.nsMsgSearchAttrib.Sender &&
      terms[1].op === Ci.nsMsgSearchOp.Is,
    "restore fields and operators",
  );
  w.onSearch();
  await until(
    () => el("threadTree").view?.rowCount === 2,
    "new search with restored parameters",
  );
  toggle();
  await reopen();
  check(
    !el("checkSearchSubFolders").checked && el("sp-pane").hidden,
    "restore subfolder setting and hidden preview",
  );
  el("clear-button").click();
  await wait(150);
  check(!saved() && w.gSearchTerms.length === 1, "Clear removes remembered parameters");
  await reopen();
  check(!saved() && values().length === 1 && !values()[0].value, "Clear survives reopening");
  el("sp-remember").click();
  type(0, "another-private-query");
  await reopen();
  check(
    !saved() && !el("sp-remember").checked && !values()[0].value,
    "opt-out leaves no saved parameters",
  );
}

var searchPreview = class extends ExtensionCommon.ExtensionAPI {
  getAPI() {
    return {
      searchPreview: {
        async start() {
          const report = { passed: [] };
          try {
            await exercise(report.passed);
          } catch (error) {
            report.error = String(error) + "\n" + error.stack;
          }
          await IOUtils.writeJSON(file("result.json"), report, { tmpPath: file("result.tmp") });
        },
      },
    };
  }
};
