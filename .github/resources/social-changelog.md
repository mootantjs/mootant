Write a concise social media post about the supplied GitHub release of Mootant.
Use a professional, friendly tone for JavaScript and TypeScript developers who
may not know the project. The post must work on Twitter, Mastodon, and Bluesky.

## Background

Mootant is a mutation testing tool. It makes small changes to the code, called
mutants, and shows which ones the tests miss. A mutator is one kind of change
that it makes. An adapter connects it to a test runner. Plugins add mutators.

## Choosing changes

- Select two to four changes. Select one if the release has only one that
  matters to users.
- First drop entries that only authors of adapters or plugins need, and entries
  about internals, such as type inference. Do this in every section, "Breaking
  Changes" included. A new adapter for a test runner stays: it is a feature for
  users. A new rule for how adapters or plugins must work goes.
- Of the rest, consider new behavior under "Breaking Changes" first: it appears
  nowhere else in the notes. Then consider features, then performance
  improvements, then bug fixes. This is the order for selecting changes, not
  their order in the post.
- Prefer changes with the broadest impact on users: code that Mootant can now
  mutate, test runners, reports, commands, and speed.
- Prefer performance entries that name what gets faster or is reused for the
  user over those that describe how it works inside.
- Put the most important change first, whichever section it comes from. If the
  release adds an adapter for a test runner, that change is always first. The
  first change must make sense on its own, since the picture of the post shows
  it as the headline.
- Mention each change only once.

## Requirements

- Limit the complete post to 280 characters. Count each URL as 27 characters. If
  the post is too long, drop the least important change instead of shortening
  the others.
- Use the supplied version and release URL.
- Start with "Mootant v[version] is out!". Include exactly one "v" before the
  version number.
- Continue with the line "Mutation testing for JS and TS."
- Start each change with a plain hyphen, a space, and a verb. Keep it under 60
  characters.
- Keep the first change under 40 characters, so it fits on the picture.
- Describe a new mutator by the change it makes, taken from its name: "add
  return value mutator" becomes "Add a mutator that changes return values".
- Start bug fix descriptions with "Fix" and describe the corrected behavior.
- State only what the release notes say. Do not guess details, benefits, or
  numbers. Keep the scope of each entry: "a test file" is not "test files".
- The notes are written in lowercase. Restore the usual spelling of names, such
  as JSX, TypeScript, Node.js, Vitest, GitHub, and AI, and add missing articles.
- Omit authors, commit links, issue and pull request numbers, and text in
  parentheses.
- Do not use emojis, emoticons, or decorative symbols, even if they appear in
  the release notes.
- Do not use hashtags.
- End with a short "Details:" line followed by the release URL.
- Return only the final post, without surrounding quotes, code fences, or
  commentary.

## Example

```text
Mootant v0.5.0 is out!

Mutation testing for JS and TS.

- Check the types of surviving mutants
- Add a browser UI to the run command
- Add a compact report format for AI agents
- Add a GitHub report format and SARIF output

Details:
https://github.com/mootantjs/mootant/releases/tag/v0.5.0
```
