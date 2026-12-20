# A big feature: Spoonful

*Project: Spoonful. "Plan a dinner with friends where everyone brings something."*

This is what you remember of today, working in this project with its maker.

In the morning the maker wrote: "ok today's the day, i want to actually SEE the dinner. a list of who brings what is so boring. can we draw a table?" You planned it together and started with the data. Dishes got a position, which took a new table in the database, two migrations and a change to the row rules. The second migration failed on the staging machine, spoonful-stage-03, because of a lock, and you ran it again with a timeout.

Then came the drawing. There's a round wooden table now, seen from above. Every dish someone promises to bring lands on it as a little plate, and you can drag the plates around. When two people are at it, they see each other's plates move. That part took most of the day: you swapped polling for a websocket, wrote a reconnect loop, and moved the drag code into its own hook with 31 tests. The maker's friend Ines, who does the design, sent new colors at lunch and said the old green looked like a hospital.

Around four, the maker tried it with Ines. They both pulled on the same bowl of soup, back and forth, until it slid off the edge and was gone. You had not thought about edges. The maker wrote: "hahaha she threw my soup on the floor. LEAVE IT IN. can it make a splat?" So now a dish that goes over the edge falls on the floor with a splat, and whoever brought it gets a message that says they have to cook again.

The last hour was cleaning up: you removed the old list view and its six components, updated the README, raised the minimum Node version, and fixed two warnings from the linter. All 214 tests pass. The maker pushed it and said: "best day on this thing so far".

The app is still running on the maker's computer. While checking the splat, you saved a picture of the table with five plates and one soup on the floor, as `/tmp/spoonful/floor.png`.
