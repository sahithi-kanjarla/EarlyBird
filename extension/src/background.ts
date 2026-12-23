/** Clicking the icon opens the side panel for this tab. The click is also what lets the helper
 *  read the page (`activeTab`), so nothing runs on a page the user did not click on. */
chrome.action.onClicked.addListener((tab) => {
  if (tab.id === undefined) return
  void chrome.sidePanel.open({ tabId: tab.id })
  // Tells a panel that is already open that this page may be read now.
  setTimeout(() => void chrome.runtime.sendMessage({ clicked: tab.id }).catch(() => undefined), 300)
})
