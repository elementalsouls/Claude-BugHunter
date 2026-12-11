# hunt-cicd — Pattern Library

> Cited public examples behind `hunt-cicd`. The **2 cited below** are clickable, content-verified HackerOne disclosures; the methodology an operator runs lives in `skills/hunt-cicd/SKILL.md`. This skill previously asserted `report_count: 18` with no backing corpus in this directory; it is now reconciled to what is actually cited (2), per the convention in this directory's README. The class is under-represented in standalone disclosures: pipeline bugs are usually filed under their impact class (RCE, file read, source leak), so the count reflects only the reports whose public subject is the pipeline itself, not the number of pipeline patterns worth hunting.

## Cited Public Examples

### `pull_request_target` RCE and token exfiltration
- **Source:** Two reports against the same browser vendor's public repositories, filed two weeks apart: a workflow running on `pull_request_target` that checked out and executed fork-controlled code, giving RCE on the runner and exfiltration of a personal access token (<https://hackerone.com/reports/3619288>) and, in a sibling repository, the same primitive positioned for a supply-chain attack on shipped releases (<https://hackerone.com/reports/3619287>).
- **Pattern shape:** `pull_request_target` runs with the base repository's secrets and a write token, on code from any fork. Any step that checks out the PR head, runs its scripts, or interpolates its metadata into `run:` is code execution as the repository.
- **Key trick:** Read every workflow triggered by `pull_request_target`, `workflow_run`, or `issue_comment`; trace where fork-controlled input (branch names, labels, titles, file contents) reaches a shell. The sibling-repository pair shows the finding is rarely unique — sweep the whole organization once one workflow falls.
