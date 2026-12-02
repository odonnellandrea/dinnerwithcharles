// Dinner with Charles: forward Chase Zelle receipts to the website, so paid orders confirm themselves.
//
// Set up once (5 minutes), signed in as the Gmail that receives info@ mail:
//   1. Go to script.google.com → New project. Delete what's there, paste this whole file.
//   2. Put the same secret you saved in Netlify as ZELLE_WEBHOOK_SECRET into SECRET below.
//   3. Save (disk icon). In the toolbar pick the function "checkZelle" and press Run once.
//      Google asks you to allow the script to read Gmail and reach the website: allow it.
//   4. Left sidebar → Triggers (clock icon) → Add Trigger: function checkZelle, event source
//      Time-driven, Minutes timer, Every 10 minutes. Save.
// From then on, every "You received money with Zelle®" email from Chase is sent to the site within
// ten minutes and labelled "Zelle → site" in Gmail. Nothing is deleted or moved.

var WEBHOOK = 'https://dinnerwithcharles.com/.netlify/functions/zelle-received'
var SECRET = 'PASTE-THE-SAME-SECRET-YOU-PUT-IN-NETLIFY'
var LABEL = 'Zelle → site'

function checkZelle() {
  var label = GmailApp.getUserLabelByName(LABEL) || GmailApp.createLabel(LABEL)
  var threads = GmailApp.search('from:chase.com subject:("received money with Zelle") -label:"' + LABEL + '" newer_than:14d')
  threads.forEach(function (thread) {
    thread.getMessages().forEach(function (message) {
      var text = message.getPlainBody() || message.getBody().replace(/<[^>]+>/g, ' ')
      var res = UrlFetchApp.fetch(WEBHOOK, {
        method: 'post',
        contentType: 'application/json',
        headers: { 'x-zelle-secret': SECRET },
        payload: JSON.stringify({ text: text, gmail_message_id: message.getId() }),
        muteHttpExceptions: true
      })
      var code = res.getResponseCode()
      if (code >= 200 && code < 300) {
        thread.addLabel(label)
        Logger.log('Sent: ' + message.getSubject() + ' → ' + res.getContentText())
      } else {
        // Left unlabelled, so it's tried again on the next run
        Logger.log('Site said ' + code + ': ' + res.getContentText())
      }
    })
  })
}
