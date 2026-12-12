# StageReady

A voice-first web app for real estate agents doing pre-staging walkthroughs.

Walk into a room, name it, and dictate what the homeowner needs to do before staging. StageReady turns the walkthrough into a clean, branded PDF checklist and a ready-to-send message for the homeowner.

## Why I built it

I work with two real estate agents. Before a listing gets staged, they walk the house and tell the homeowner what to move, pack, or clear out. I once turned one of those walkthroughs into a checklist by hand, and it took a while. StageReady does the same thing in the time it takes to walk the house.

## Features

- **One recording for the whole house.** Tap the mic once, walk through, and say each room name followed by what needs to happen
- **AI sorting** turns the recording into rooms and clean task bullets (Claude Sonnet with a detailed staging-expert prompt and worked example, through a small Cloudflare Worker so the API key never touches the page). If there's no signal, basic on-device sorting takes over
- **Review and edit** every room and task before making the PDF
- **Owner vs. team tags.** End a task with "our team will do it" and it's tagged for the agents' team automatically, or tap to switch
- **Branded PDF** with the brokerage logo, organized by room, owner tasks first
- **Shareable checklist link.** The homeowner gets a short text with a link that opens a clean, branded checklist they can tick off on their phone. The whole list is compressed into the link itself, so nothing is stored on a server. The page has a Save as PDF button, and the PDF can also be attached
- **Crew jobs.** Dictate instructions for the crew (storage pickups, moves between houses) and AI turns them into an ordered checklist by stop, with addresses, a "bring with you" list, and where each piece goes
- **Private by design.** Everything is saved on the phone. No accounts, no database, nothing uploaded except the recording sent for AI sorting
- **Works offline** after the first visit, so a basement with no signal is fine
- Add to Home Screen on iPhone and it runs like an app

## Tech

Plain HTML, CSS, and JavaScript in a single file, hosted on GitHub Pages. Speech uses the browser's built-in Web Speech API. PDFs are generated on the device with [jsPDF](https://github.com/parallax/jsPDF). A service worker caches the app for offline use. The `worker/` folder holds the Cloudflare Worker that calls the Claude API with structured JSON output.

## How it was built

This was my idea, and I designed the workflow, layout, and PDF format. I built it with AI-assisted development (Claude), going back and forth on design choices and testing it against a real walkthrough checklist.

Logo used with permission.
