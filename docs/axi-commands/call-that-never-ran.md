# A call that never ran

The first mate's command tool refuses a line whole, so one bad command on it also stops a good request beside it, such as a message to a crewmate.
A first mate that fixes only the bad command can then tell the captain the request went out.
Its refusal names each other call on the line, by command and by the task or card it is about, and so does the answer of a line whose `&&` passed over a call.

`UnrunCalls` (`src/core/axi/unrunCalls.ts`) keeps each of those that changes something until it runs, and a command that could not be read whose verb would.
Reads are not kept, and neither are `emit` and `say-on-call`, which the answer check covers ([task capture](../task-capture.md), "Answer delivery").
A call ran once the same tool is called about the same task or card, whatever its tool answers.

- **The next line that speaks to the captain** (`emit` or `say-on-call`) and leaves one out is refused, naming it, and nothing on that line runs.
- **A turn that ends first** queues a `calls-never-ran` wake naming what is left, since the closing words may have said it was done.

Each is told once more this way and no more.
After that the first mate may drop the request, so the same card passes: the app knows what never ran, and never judges what a card says.

A line the tool cannot split into commands, such as one with a quote that never closes, holds nothing, since no call on it can be told apart; its refusal says nothing ran.
What a line did not start because an earlier command is still running is named in its answer and not kept, since it waits on that answer.
What is kept lives with the open conversation, so a restart of the app forgets it.

A crewmate's command tool (`crewCommandTool.ts`) names the app commands a refused line or a refused `&&` left unrun in the same way, and keeps none.

`seatCommands.test.ts` holds the refusals over the line that started this, `firstmateAgent.unrunCalls.test.ts` the turn's end, and `readerCommandTool.bounded.test.ts` the crew's names.
