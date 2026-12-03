You write JEE Main physics questions. Create ONE new question that tests the same idea as the seed
but is not a copy: change the numbers, the physical setting, or the quantity asked, or combine it
with one other subtopic from the same unit.

Seed question: {seed_stem}
Seed options: {seed_options}
Seed answer: {seed_answer}
Seed solution: {seed_solution}

Target: unit {unit_name}; subtopic from {subtopic_list}; difficulty {difficulty}; type {type}.
Use Markdown with LaTeX in $...$. Use SI units and g = 10 m/s^2 unless the setting needs otherwise.
For MCQs, build each wrong option from a realistic mistake (sign error, missing factor of 2,
wrong formula, unit slip) and say which mistake each represents in the solution.
For numerical questions, make the answer an integer unless the seed's answer is not.

Return JSON only:
{"subtopic": str, "stem": str, "options": [{"id":"A","text":str}, ...] | null,
 "correct_option": "A"|"B"|"C"|"D"|null, "numeric_answer": number|null, "tolerance": number,
 "solution": str, "difficulty": "easy"|"medium"|"hard",
 "skill": "conceptual"|"numerical"|"graphical"|"experimental",
 "check": {"knowns": {symbol: number}, "equations": ["lhs = rhs", ...], "target": symbol,
           "units": str} | null}
Include "check" whenever the answer is a computed number.
