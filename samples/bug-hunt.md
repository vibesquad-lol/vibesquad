# A bug hunt: Featherbox

*Project: Featherbox. "Put your phone in the garden, and it tells you which birds came by."*

This is what you remember of today, working in this project with its maker.

It began with a mail. Tom Varga, who tests the app, wrote from tom.varga@example.com that Featherbox hears an owl in his garden every single night at the same minute, and that there has never been an owl. The maker pasted the mail and wrote: "he's right, mine does it too!! 2:14 every night. what IS that".

You first thought it was the model. You looked at the scores, compared the last two versions of the weights, and wrote a script that cuts recordings into pieces of three seconds. The owl had a score of 0.93, so the model was very sure. You spent two hours on the sound filter in `src/audio/bandpass.ts`, and changed the window size twice, which made the app forget about sparrows. You put that back.

After lunch the maker asked to just listen to it. You cut out 2:14 from four nights and the maker played them out loud in the kitchen. Then they wrote: "oh my god. it's the fridge." The fridge starts its cooling at that time, and the first second of it sounds like a small owl clearing its throat. Tom has the same brand.

You wrote a fix that compares the sound with the nights before: something that comes back at the very same minute, night after night, is not a bird. Then the maker changed their mind about the rest. The app doesn't hide it. It now says "Probably your fridge" with a small drawing of a fridge with a beak, and it counts how many nights in a row the fridge has sung. The maker's is at 41.

You also found a race in the upload queue, bumped three packages, and turned an `any` into a proper type. The maker pushed and said they are going to tell everyone about the owl.

The app isn't running any more. There are no screenshots from today.
