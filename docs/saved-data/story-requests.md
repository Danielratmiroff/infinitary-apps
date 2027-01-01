# One pull request per story

The choice is one settings row per project, `flag:story-requests:<project id>`, and the project's saved delivery stays `direct-pr`.
It adds no migration.
A build from before the choice reads the project as pull requests: its approved plans push each part and open requests with no hold, and it neither reads nor clears the row.
Tasks already filed keep their saved local-only delivery, so under an older build each sub-task still ends on a local merge card of its own, into the story's local branch.
A computer that runs work keeps `storyRequests` in its task's branch note; a build from before it ignores the field.
