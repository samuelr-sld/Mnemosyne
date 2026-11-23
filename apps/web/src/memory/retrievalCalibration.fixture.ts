// Card P1-BE-04: 20 labelled question pairs over a small synthetic vault. Fake content only, no real data.
// `answer` is the note that holds the answer, or null when the vault has nothing relevant (the expected result is no chunks).

export const NOTES: Record<string, string> = {
  'react-hooks': 'useEffect runs after render. Return a cleanup function to unsubscribe from listeners. Missing dependencies in the array cause stale closures, so lint with exhaustive-deps.',
  'postgres-migration': 'Migration plan for the orders database: add the nullable column first, backfill in batches of 5000 rows, then add the NOT NULL constraint. Run it during the low traffic window on Sunday.',
  'docker-deploy': 'To deploy: build the image with docker build -t app:latest ., push to the registry, then restart the service on the VPS with docker compose up -d. Check logs with docker compose logs -f.',
  'thesis-notes': "Thesis chapter 3 methodology: survey of 120 students, stratified sampling by year level, Likert scale responses analyzed with Cronbach's alpha for reliability.",
  'recipe-adobo': 'Chicken adobo: marinate chicken in soy sauce, vinegar, garlic and bay leaves for one hour. Simmer for 40 minutes until the sauce thickens. Serve with garlic rice.',
  'trip-plan': 'Baguio trip in December: leave Friday night by bus, stay at the pension near Session Road, visit the strawberry farm and the night market. Budget 6000 pesos per person.',
  'gym-plan': 'Workout split: Monday chest and triceps, Wednesday back and biceps, Friday legs and shoulders. Increase the weight by 2.5 kg when all sets hit twelve reps.',
  'git-notes': 'Git rebase workflow: git fetch origin, git rebase origin/main, resolve conflicts, then git push --force-with-lease. Never rebase a branch other people have pulled.',
  'css-grid': 'CSS grid centering: display grid with place-items center on the container. Use minmax(0, 1fr) columns to stop long content from overflowing.',
  'meeting-notes': 'Capstone meeting with the adviser: submit the revised proposal by the 15th, add a risk table, and rehearse the defense slides twice before the panel.',
  budget: 'Monthly budget: rent 4500, food 5000, transport 1200, subscriptions 600. Save 10 percent of the allowance before spending on anything else.',
  'study-habits': 'Study habits: sleep at least seven hours before exams, review flashcards in the morning, and take a ten minute break after every fifty minutes of reading.',
};

export const QUESTIONS: { question: string; answer: string | null }[] = [
  { question: 'How do I stop a React component from leaking subscriptions?', answer: 'react-hooks' },
  { question: 'Why does my effect read an old value of state?', answer: 'react-hooks' },
  { question: 'When should I add the NOT NULL constraint during the database change?', answer: 'postgres-migration' },
  { question: 'When is the quiet window to run the migration?', answer: 'postgres-migration' },
  { question: 'What commands put the new container version live on the server?', answer: 'docker-deploy' },
  { question: 'Which sampling method did I use for the student survey?', answer: 'thesis-notes' },
  { question: 'How long should the chicken simmer?', answer: 'recipe-adobo' },
  { question: 'Where are we staying in the mountain city next month?', answer: 'trip-plan' },
  { question: 'What exercises are on Friday?', answer: 'gym-plan' },
  { question: 'How can I safely force push after rebasing?', answer: 'git-notes' },
  { question: 'How do I center a div using grid?', answer: 'css-grid' },
  { question: 'What does the adviser want before the defense?', answer: 'meeting-notes' },
  { question: 'How much am I spending on rent and food each month?', answer: 'budget' },
  { question: 'How many hours of sleep before an exam?', answer: 'study-habits' },
  // Nothing in the vault answers these. The first three are on topics near a real note (hard negatives).
  { question: 'How do I set up a Kubernetes cluster with autoscaling?', answer: null },
  { question: 'What is the recipe for chocolate pancakes?', answer: null },
  { question: 'How do I train a neural network on images?', answer: null },
  { question: 'What is the capital of Australia?', answer: null },
  { question: 'How do I change a flat bicycle tire?', answer: null },
  { question: 'Who won the basketball finals last year?', answer: null },
];
