# StageReady

A voice-first web app for real estate agents doing pre-staging walkthroughs.

Walk into a room, name it, and dictate what the homeowner needs to do before staging. StageReady turns the walkthrough into a clean, branded PDF checklist and a ready-to-send message for the homeowner.

## Why I built it

I work with two real estate agents. Before a listing gets staged, they walk the house and tell the homeowner what to move, pack, or clear out. I once turned one of those walkthroughs into a checklist by hand, and it took a while. StageReady does the same thing in the time it takes to walk the house.

## Features

- **Dictate tasks room by room** with one big mic button (typing works too)
- **Owner vs. team tags.** End a task with "our team will do it" and it's tagged for the agents' team automatically, or tap to switch
- **Branded PDF** with the brokerage logo, organized by room, owner tasks first
- **Homeowner message** generated from the walkthrough (warm or brief), ready to send with the PDF from the iPhone share sheet
- **Private by design.** Everything is saved on the phone. No accounts, no server, nothing uploaded
- **Works offline** after the first visit, so a basement with no signal is fine
- Add to Home Screen on iPhone and it runs like an app

## Tech

Plain HTML, CSS, and JavaScript in a single file, hosted on GitHub Pages. Speech uses the browser's built-in Web Speech API. PDFs are generated on the device with [jsPDF](https://github.com/parallax/jsPDF). A service worker caches the app for offline use.

## How it was built

This was my idea, and I designed the workflow, layout, and PDF format. I built it with AI-assisted development (Claude), going back and forth on design choices and testing it against a real walkthrough checklist.

Logo used with permission.
