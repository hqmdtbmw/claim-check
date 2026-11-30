# Claim Check

Paste a claim, see what the evidence says. With sources.

I kept seeing wild claims in group chats and on timelines, and nobody ever checked them before sharing. So I built this. Paste the claim, it looks up Wikipedia and shows you what the sources actually say, for and against, then gives you a plain verdict. Right now it only checks Wikipedia. More sources later.

## How it works

1. **You paste a claim.** Anything, like "The moon landings were faked" or "Humans use only 10% of their brains". A short one counts too, "Vaccines work" is two words and still worth checking. Got a few at once? Switch to "Several claims" and paste one per line. It checks them one after another and shows you a short verdict for each, with the sources tucked under it when you want to see them. I run a check with Ctrl+Enter (Cmd+Enter on a Mac) when I am pasting claim after claim, it beats clicking the button every time.
2. **It pulls the important words out** and searches Wikipedia for the articles that cover the topic. The sources come back in the order Wikipedia ranked them, so the closest match is first, and a real article with no extract still shows up, with the reason line on its own. I added a language picker above the box, so I can check a claim against the French or Spanish Wikipedia too, and it remembers the language I picked last. If the first search finds nothing, it tries again with a shorter search, dropping words until something turns up, before giving up. If the first few sources are thin, there is a button under them that loads the next few, so I can keep going without retyping the claim.
3. **Each article gets sorted.** If it lines up with the claim, it counts as supporting. If it uses words like "myth", "debunked" or "no evidence", it counts as pushback. The rest is just background. I also watch out for claims that say "not", like "The moon landings were not faked": a source that debunks the faked idea lines up with that claim instead of counting against it, and the reason under the source says so in plain words. Under every article there is a short line in plain words saying why it landed there, like which words from your claim it mentions and which pushback words it uses. Under that line, a sentence or two in the article's own words, so you can see what it actually says before you click through. When Wikipedia gives no usable extract, the reason line stands on its own. Under each source there is also the date the article was last updated, so you can tell fresh evidence from a page nobody has touched in years. If Wikipedia gives no date for a page, the line is simply left out. I also show a small picture next to each source when Wikipedia has one, so I can spot the right article at a glance. Above the sources there are small buttons to look at just the ones that line up with the claim, just the ones that push back, or just the background. The buttons only change what you see on the page, the copy button still copies every source.
4. **You get a verdict and the sources.** The verdict is only a guide. The linked articles are the real answer, so read them before you share the claim. When the evidence is thin, I say so under the verdict, like when I only found one source or none of the sources actually speaks to the claim.
5. **Your last few checks are saved in your browser**, so you can run one again with one click. Checking one again always runs it as one claim, even if you had switched to Several claims, so a short claim you saved still checks. Each one shows the verdict it got, coloured so you can see at a glance what you found: green when the evidence lined up, red when it raised doubts, amber when the picture was mixed. It also shows when you checked it, like "checked 2 hours ago", so a verdict from days ago reads as old news next to a fresh one. The ages tick on their own while the page sits open, so "checked just now" becomes "checked 1 minute ago" without reloading. The verdict shown is only what that check found at the time. Checking again runs the live check from scratch, it never trusts the old verdict. Nothing is uploaded anywhere. You can also download a copy of the list as a plain text file, from the button under it, if you want to keep it or send it to someone.

You can share a check too. When you check a claim, the link in your address bar holds the claim, so just copy it and send it. Anyone opening the link sees the same claim checked. A batch works the same way, the link holds every claim in it. I added a Copy link button next to the copy button, so you can grab the link in one tap instead of copying it out of the address bar.

## Checking a few at once

I usually check claims one at a time, but a paragraph someone forwarded has five claims in it, not one. So there is a batch mode. Flip the toggle above the box to "Several claims", paste one claim per line, and it runs through them in order. You get a short list: each claim, its verdict, and the sources if you open it up. At the top it sums up the batch in one line, like how many look right and how many found nothing, so you can see the shape of it before opening any claim. The copy button copies all of them at once, with that summary line at the top, and each claim lands in your recent checks on its own. The link holds the whole batch too. When you check a few claims at once, the address bar holds all of them, so you can copy the link and send it, and anyone opening it sees the same batch checked.

## Run it

No build step, no API key, no account. Serve the folder with any static server:

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000. Or drop the folder on GitHub Pages, Netlify or Vercel. It is plain HTML, CSS and JavaScript.

## Try it

- "The moon landings were faked". The sources push back hard.
- "Humans use only 10% of their brains". The sources call it a myth.
- "Apollo 11 landed the first humans on the Moon". The sources line up.
- "Vaccines work". The sources line up.

I put the same claims as buttons on the page, so you can tap one instead of typing, and each one always checks as one claim.

## Tests

```bash
npm test
```

The tests cover the claim analysis: pulling keywords out of a claim, sorting evidence into supporting, questioning or related, explaining each sorting in plain words, trimming a source extract down to a sentence or two, turning a set of results into a verdict, saying plainly when the evidence is thin, showing when each source was last updated and showing a small picture next to each source when Wikipedia has one, showing the sources in the order the search ranked them and keeping a real article with no extract in the list while leaving out a page Wikipedia says is missing, saying how long ago each recent check was made and keeping those ages fresh while the page sits open, and splitting pasted text into one claim per line for batch checks, and letting a short claim through when it is the only one in the box, and turning the recent checks into a plain text file you can download. I also test the minute timer itself by loading the real page script behind a stub page, checking it is set for sixty seconds, that a tick only refreshes the ages and fetches nothing, and that it stops when the page goes away. The same stub page proves the Ctrl+Enter shortcut runs the check through the form submit, and that a plain Enter does nothing, and that the download button hands the browser the recent checks as a text file with today's date in its name. They also cover the shorter-search retries, which try the full query first and then fewer keywords when the first search finds nothing. They also cover loading more sources: the next page is fetched for the same claim, new articles are added without showing any twice, and the button goes away when there is nothing left to fetch. Loading more also keeps your place: the filter you picked stays picked, and in a batch the claims you opened stay open. And they cover claims that say "not": the same debunking source has to line up for "The moon landings were not faked" and push back on "The moon landings were faked", with the reason line saying why. They also cover checking a saved claim again: a short one like "Vaccines work" still checks even when Several claims mode is on, because the re-check runs it as one claim, and a missing row does nothing. They run with plain Node, no dependencies.

## What it can't do yet

- Wikipedia only, for now. A claim Wikipedia does not cover gets "Nothing found", not an answer.
- The verdict is a reading of the articles, not a fact checker. If the articles are wrong or thin, the verdict will be too.
- It checks what the claim says, not who said it or why.

## License

MIT. See [LICENSE](LICENSE).
