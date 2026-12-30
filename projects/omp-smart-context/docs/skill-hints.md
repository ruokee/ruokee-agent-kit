# Skill hints

[中文](./skill-hints.zh.md)

Enable `skillHintsEnabled` in [plugin settings](../README.md#configuration) and restart OMP. The default is off. In a main session, keep Skill discovery on and a tool that reads Skill URLs enabled. Install a Skill with a `keywords.yaml` file alongside its `SKILL.md`. For example, a review Skill called `quality` might include:

```yaml
keywords:
  - Shotgun Surgery
  - 霰弹式修改
  - Primitive Obsession
```

Ask `这里有霰弹式修改吗？` in a new conversation. The first model request receives a separate hint:

```text
Skill hints:
- quality: 霰弹式修改
```

The model decides whether to read the Skill. Each hint follows the original user message in model requests. If you send a second question while the agent is working, it can finish the first task and still see the suggestion beside your question.

The extension saves the suggestion once on the current session branch. Tool calls, retries and later turns keep it in place. Resuming the session restores the same suggestion, even after a keyword list changes. Reading a Skill affects suggestions for new submissions. An ignored suggestion can appear again on a new submission.

After compaction, rewind or a branch switch, the hint follows its source message. Once the message leaves the active context, its hint leaves too. A summary alone does not restore a hint.

## Display

The interactive terminal shows the same filtered list the model received. It records a recommendation, not a successful read. Nothing appears when the list is empty.

On hosts with transcript-only messages, a preview appears above the editor while the agent works. OMP saves a **Skill hints** row when the run settles. Resume the conversation to see it again. The saved row stays out of model requests and compaction summaries. Older hosts such as OMP 18.13.3 show an immediate notification only.

To keep sending hints to the model silently, run the following command and restart OMP. The default is `true`. Existing history rows remain visible.

```bash
omp plugin config set @ruokee/omp-smart-context skillHintsDisplay false
```

## Choose terms

Use distinctive literal phrases. Add spelling variants and plurals explicitly. Each installed language can carry terms in multiple languages. English matches whole words next to punctuation or Chinese, ignoring case and variations in whitespace. Chinese matches contiguous text. At the same position the longest phrase wins. Multiple Skills can share a term. All eligible matches are grouped by registered Skill name in first mention order. Each group keeps the first spelling of each distinct term.

Headings, lists, inline code and link labels count. Fenced code, blockquotes, paths and URLs are excluded. Tool output, peer messages and synthetic prompts do not trigger suggestions. An explicit Skill invocation contributes its arguments, not the instruction body.

## Check the result

`/smart-context` shows `skillHints` and, when enabled, the number of indexed lists and invalid files. Counts begin at zero. The first submission builds the index from available Skills. Restart after editing a list. Missing files are optional. An unreadable file, malformed YAML or a `keywords` value other than a list of nonblank strings excludes that list. Turning the switch off and restarting removes the handler.

Hidden and manual-only Skills are excluded. A full entry in a surviving read result or Skill invocation suppresses a new hint. A mention, failed read or excerpt is insufficient. After compaction or branch navigation the current messages decide. Check with a second request after a full read, then start a fresh conversation and repeat the same request. Only the fresh conversation should need a hint.
