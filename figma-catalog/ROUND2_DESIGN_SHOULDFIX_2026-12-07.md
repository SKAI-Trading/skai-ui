# Wallet round 2: design should-fixes left open (fold for wave80y, HQ-689)

Round 2 closed 2026-11-24 (HQ-236) and went to SKAI HQ. Its design reviews passed each group but left the
measurements below as should-fixes. This file only records them: it makes no design or money-policy decision. A fix
is its own item, and a line closes here when its board and the built screen agree.

Sources: the round-2 review reports of the wallet groups (skai-wallet `1f6ad5a0` controls, `e996f7e7` money,
`eb62cba9` account, `6d2e5d51` home, `e8ccd01c` receive) and `docs/product/V1_TODO.md` ("Wallet round 2" block).
The lane logs (`lanes/r2-<lane>.md`, `lanes/r2-fold-todo.md`) live in a scratch folder this item could not read, so
the figures below are the ones the item body carried. Re-measure against the boards before building a fix.

Not yet checked against origin/main and open branches: this worktree holds skai-ui and docs only, not skai-wallet.
Whoever builds one of these checks that wallet's main first, and names the branch here if it is already fixed.

| Group | Screen and width | Should-fix |
|---|---|---|
| home | Insights card, 375 | the card is 4 px higher than the board |
| home | allocation card | percents show two decimals |
| home | undrawn band | the remove badge is not on any board |
| account | Backup, 768 and 375 | 2 to 4 px off the board |
| account | Link external wallet | the label is 3 to 4 px short |
| receive | share sheet, 375 | the View full screen button and the action row's CTAs differ from the board |
| receive | title gap | 10 px at 375 against 12 px from 768 |
| money | TransactionProcessing | the close tap area is 42 px, not 44 |

Related rows in `design-requests.tsv`: `backup-your-wallet-type` (pick 25), `swap-approvals-warnings` (pick 26),
`batch-send-dock-over-sidecar`, `header-account-pill-search-bell`.

Kept in `docs/product/V1_TODO.md`, not here: cross-chain Swap shows success at broadcast (HQ-687), the held
Approvals commit (HQ-686), and the follow-ups of HQ-688.
