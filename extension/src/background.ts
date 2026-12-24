import { answer } from './messages.ts'

/** Clicking the icon opens the side panel for this tab. The click is also what lets the helper
 *  read the page (`activeTab`), so nothing runs on a page the user did not click on. */
chrome.action.onClicked.addListener((tab) => {
  if (tab.id === undefined) return
  void chrome.sidePanel.open({ tabId: tab.id })
  // Tells a panel that is already open that this page may be read now.
  setTimeout(() => void chrome.runtime.sendMessage({ clicked: tab.id }).catch(() => undefined), 300)
})

// The user's details are for this helper's own pages only, not for code that runs inside a page.
void chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' })

/** Messages from the JobScoop web app. Chrome delivers them only from the address in the
 *  manifest (`externally_connectable`); `answer` checks the sender and every field again. */
chrome.runtime.onMessageExternal.addListener((message, sender, reply) => {
  void answer(message, sender).then(reply)
  return true
})
