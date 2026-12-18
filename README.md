# Life Goals · Reading

A free reading-goal tracker for phone and computer. Set a yearly or monthly goal, log pages, and watch each finished book light a star in a night-sky constellation.

**Open it:** https://blaiseo13.github.io/life-goals/ and tap **Sign in with Google**. Free, no ads, no card.
On a phone, add it to your home screen (iPhone Safari: Share > Add to Home Screen; Android Chrome: menu > Install app).
Try it without signing in: add `?demo=1` to the address (sample data, kept only in your browser).

## What you get
- **Today:** the books you are reading, page X of Y, log reading, mark finished, your goal.
- **Calendar:** pages read per day, a star on days you finished a book.
- **Shelf:** every finished book with its date.
- **Friends:** invite a friend with a link; you each see the other's current books and goal progress.

## Privacy
- Your books, reading log, calendar and goal settings are visible only to you.
- Friends who accept your invite see only what you are reading now (title, author, cover, page) and your goal progress. Nothing else.
- Either friend can remove the other at any time. Invite links expire after 7 days.
- Sign-in is Google via Firebase; data is stored in Firestore and protected by the rules in `firestore.rules`.

## For developers
Plain HTML/CSS/JS, no build step. `firebase-config.js` holds the public web config (set it to `null` for demo mode).
Tests: `node tests/rules-mirror.test.js` (offline rules mirror) and `node tests/ui-check.js <shots dir>` (headless Chrome; needs puppeteer).
