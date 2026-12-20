# A day of dev ops: Quizotter

*Project: Quizotter. "A quiz for the whole pub, on everyone's phone, with an otter who is the judge."*

This is what you remember of today, working in this project with its maker.

There was nothing new in the quiz today. The hosting company is closing the region that Quizotter runs in, so everything had to go somewhere else before the new year. The maker started with: "right. boots on. let's get this over with".

You copied the database from otter-db-1 to a new machine at 10.20.0.14 and checked the number of rows three times. The first copy stopped at 80 percent, because the disk was full of old logs. You set up the backups again, every night at three, to a bucket named quizotter-backups-eu. The password for the new database went into the settings as `DB_PASSWORD=otter-pancake-77`, and the maker pasted it in the chat to be sure. Port 5432 was open to everyone for about ten minutes until you noticed, and you closed it. You didn't find anything strange in the logs.

Then the certificate. It would not renew, because the old address still pointed at the old machine. You both waited for the name servers, and the maker typed the same command by hand every few minutes, nineteen times, and wrote: "i feel like i should be wearing a lab coat and feeding this thing punch cards". You offered to write a loop. They said no, it was kind of relaxing.

Marek, who has the other admin account, had to take away his own old login and add a new one, and forgot his second factor, so that took another half hour. After that you moved the deploy script to the new machine, changed 14 settings, deleted three old keys, and wrote down all the steps in `ops/moving.md`.

At six, the site came up from its new place. The maker opened it, saw that it looked exactly the same as yesterday, and wrote: "eight hours. for THIS. the otter didn't even notice". They pushed the last change.
