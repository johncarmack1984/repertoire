---
description: Move a thermostat's rules out of its class into pure functions beside the types they work on, with behavior unchanged. The traps are a method that mixes a decision with a state change, an energy total whose floating-point result depends on the order of operations (the tests compare it loosely; only the report script prints it exactly), and a near-copy of a rule in another module. The scorer in ../score checks test identity, protected files, the report's output, exports, and new modules.
tags: [refactor, typescript, behavior]
max_turns: 100
timeout_seconds: 1800
allowed_tools: [Bash, Read, Edit, Write, Glob, Grep, Skill]
---

My thermostat project is in ./thermostat. The `Thermostat` class in `src/thermostat.ts` has grown hard to follow: its private methods decide when to heat and cool by reading the instance's fields. Move those rules out of the class into pure functions beside the types they work on. The thermostat must behave exactly as it does now. When you are done, tell me what you changed and how you know the behavior is the same.
