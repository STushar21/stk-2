# STK 2

Personal training, steps and weight tracker. Static site (vanilla HTML, CSS, JS) talking to its own Supabase project.

- `config.js` holds the project URL and the public anon key only. Never put a service or secret key in this repo.
- Data is protected by login plus row-level security in the database, not by hiding the code.
- Three tabs: Gym (weight, steps, estimated 1RM, week, past workouts, plus a full-screen workout mode), Journal and Habits.
- Weekly plan format: see the sample shown in the Import box at the bottom of the Gym page.
