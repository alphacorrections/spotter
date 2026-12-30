// The words on the Body screen: what each part is, how to train it, and where the numbers come from.
// Plain statements only. Anything with a number in it names its study in SOURCES.

// Model group -> the muscle on your log that colours it (most are their own).
export const UNIT_OF = { rhomboids: "traps_mid" };

export const MUSCLE = {
  chest_upper: ["The upper pec, running from the collarbone. Lifts the arm forward and up.", "Incline presses, low-to-high flyes."],
  chest: ["The big fan of the pec. Pushes, and brings the arm across the body.", "Bench press, dips, flyes, push-ups."],
  delt_front: ["Front of the shoulder. Raises the arm forward and works in every press.", "Overhead press. Most pressing already covers it."],
  delt_side: ["Side of the shoulder. Lifts the arm out sideways and gives the shoulder its width.", "Lateral raises, upright rows."],
  delt_rear: ["Back of the shoulder. Pulls the arm back and balances all the pressing.", "Reverse flyes, face pulls, wide rows."],
  traps_upper: ["Top of the trapezius. Shrugs the shoulders and holds them under heavy carries and deadlifts.", "Shrugs, deadlifts, carries."],
  traps_mid: ["Mid and lower traps, with the rhomboids under them. They pull the shoulder blades together.", "Rows of every kind, face pulls."],
  rhomboids: ["Under the mid traps. They pull the shoulder blades together.", "Rows of every kind, face pulls."],
  lats: ["The widest muscle of the back. Pulls the arm down and back.", "Pull-ups, pulldowns, rows with the elbow close."],
  biceps: ["Front of the upper arm, with the brachialis under it. Bends the elbow and turns the palm up.", "Curls. Chin-ups and rows help."],
  triceps: ["Back of the upper arm, three heads. Straightens the elbow.", "Pushdowns, overhead extensions, dips, close-grip presses."],
  forearms: ["The wrist and finger muscles. Your grip.", "Heavy holds, carries, wrist curls. Pulling work covers a lot."],
  abs: ["Rectus abdominis, the six-pack. Curls the trunk and braces it.", "Crunches, leg raises, rollouts."],
  obliques: ["The sides of the waist. Twist and side-bend the trunk, and stop it twisting under load.", "Wood chops, side planks, Pallof presses."],
  erectors: ["Columns of muscle along the spine. Hold the back straight under load.", "Deadlifts, back extensions, good mornings."],
  neck: ["The muscles that hold and turn the head.", "Rarely trained directly. Shrugs and carries reach some of it."],
  glutes: ["Gluteus maximus. Drives the hip straight: standing up, sprinting, jumping.", "Hip thrusts, squats, deadlifts, lunges."],
  abductors: ["Gluteus medius and minimus on the side of the hip. Keep the pelvis level when you stand on one leg.", "Cable or machine abductions, side-lying raises, single-leg work."],
  quads: ["Four muscles on the front of the thigh. Straighten the knee.", "Squats, leg press, leg extensions, lunges."],
  hams: ["Back of the thigh. Bend the knee and help straighten the hip.", "Leg curls, Romanian deadlifts."],
  adductors: ["Inner thigh. Pull the leg in and help out of the bottom of a squat.", "Adductor machine, wide squats, Copenhagen planks."],
  calves: ["Gastrocnemius and soleus. Point the foot: every step and every jump.", "Standing and seated calf raises."],
};
// Shown on the model, not coloured from the log.
export const SUPPORT = {
  cuff: ["Rotator cuff", "Four small muscles that hold the ball of the shoulder in its socket.", "External rotations and face pulls keep it strong."],
  serratus: ["Serratus", "Wraps the ribs under the arm. Slides the shoulder blade forward when you punch or press.", "Push-ups with a full reach at the top."],
  hipflex: ["Hip flexors", "Iliopsoas and sartorius. Lift the knee.", "Hanging knee raises and sprinting work them."],
  shins: ["Shins", "Front and side of the lower leg. Lift the foot and steady the ankle.", "Toe raises. Walking and running do most of the work."],
  ribs_m: ["Rib muscles", "The muscles between the ribs. They lift and lower the rib cage as you breathe.", ""],
  hands_feet: ["Hands and feet", "The small muscles of the hands and feet: fine grip and balance.", ""],
  jaw: ["Jaw", "The chewing muscles.", ""],
  tendon: ["Tendons", "The Achilles, the band down the outside of the thigh and the midline of the abs. They carry a muscle's pull to bone.", ""],
};
export const BONE = {
  skull: ["Skull", "Protects the brain."],
  spine: ["Spine", "The column of vertebrae and the discs between them. It carries the load in squats, deadlifts and carries."],
  ribcage: ["Rib cage", "Twelve pairs of ribs and the breastbone. They guard the heart and lungs and move with every breath."],
  girdle: ["Shoulder blades and collarbones", "The base every arm movement works from."],
  arm_bones: ["Arm bones", "Humerus, radius and ulna."],
  hand_bones: ["Hand bones", "Wrist, palm and finger bones."],
  pelvis: ["Pelvis", "Passes load between the spine and the legs. The hip is one of the places bone strength matters most as you age."],
  leg_bones: ["Leg bones", "Femur, kneecap, tibia and fibula. The femur is the longest bone in the body."],
  foot_bones: ["Foot bones", "Ankle, arch and toe bones."],
};
// Which bones each kind of lifting loads.
export const BONE_LOAD = {
  spine: ["erectors", "quads", "glutes", "traps_upper"], pelvis: ["glutes", "quads", "hams", "adductors"], leg_bones: ["quads", "hams", "glutes", "calves"], foot_bones: ["calves", "quads"],
  ribcage: ["chest", "lats", "abs"], girdle: ["chest", "lats", "traps_mid", "delt_front", "delt_side"], arm_bones: ["biceps", "triceps", "chest", "lats"], hand_bones: ["forearms", "biceps", "lats"], skull: [],
};
export const ORGAN = {
  heart: ["Heart", "heart", "A muscle that never rests. Steady cardio teaches it to move more blood with each beat."],
  arteries: ["Arteries", "heart", "The aorta and the main arteries to the arms and legs."],
  lungs: ["Lungs", "lungs", "Where oxygen gets in and carbon dioxide gets out. Hard intervals are what push them hardest."],
  diaphragm: ["Diaphragm", "lungs", "The main breathing muscle: a dome under the lungs that flattens to pull air in."],
  brain: ["Brain", "brain", "Runs every rep, and does much of its recovery work while you sleep."],
  liver: ["Liver", "fuel", "Stores fuel and releases it when you work, and clears what hard effort leaves behind."],
  stomach: ["Stomach", "fuel", "Where the food you train on starts to be broken down."],
  gut: ["Intestines", "fuel", "Where protein, carbohydrate and water are absorbed."],
  pancreas: ["Pancreas", "fuel", "Makes insulin, the signal that moves sugar from the blood into muscle."],
  spleen: ["Spleen", null, "Filters the blood. Nothing in training targets it."],
  kidneys: ["Kidneys", "fluids", "Balance the body's water and salt."],
  bladder: ["Bladder", "fluids", "Pale yellow is a simple sign you are drinking enough."],
  adrenals: ["Adrenal glands", "stress", "Make adrenaline and cortisol, the hormones of effort and stress."],
};
export const SYSTEMS = [
  ["heart", "Heart and blood vessels", ["heart", "arteries"]],
  ["lungs", "Lungs and breathing", ["lungs", "diaphragm"]],
  ["brain", "Brain and sleep", ["brain"]],
  ["fuel", "Fuel and digestion", ["liver", "stomach", "gut", "pancreas"]],
  ["fluids", "Kidneys and fluids", ["kidneys", "bladder"]],
  ["stress", "Stress hormones", ["adrenals"]],
];

export const SOURCES = [
  ["sets", "Weekly sets and growth", "Across 15 studies, more weekly sets per muscle meant more growth. The groups compared were under 5 sets, 5 to 9, and 10 or more.", "Schoenfeld, Ogborn, Krieger. J Sports Sci 2017.", "https://pubmed.ncbi.nlm.nih.gov/27433992/"],
  ["high", "When more sets stop helping", "In 7 trials of trained young men, more than 20 weekly sets grew the quads and biceps no more than 12 to 20 did. The triceps did gain more.", "Baz-Valle and others. J Hum Kinet 2022.", "https://pubmed.ncbi.nlm.nih.gov/35291645/"],
  ["half", "Why helpers count half", "Counting a set as 1 for the target muscle and 0.5 for muscles that assist fitted muscle growth best across 67 studies. Each added set gives a little less than the one before.", "Pelland and others. SportRxiv 2024 (preprint).", "https://sportrxiv.org/index.php/server/preprint/view/460"],
  ["freq", "How often to train a muscle", "Across 25 studies, training a muscle more often made no real difference to growth when the weekly sets were the same. Extra days help when they let you fit in more sets.", "Schoenfeld, Grgic, Krieger. J Sports Sci 2019.", "https://pubmed.ncbi.nlm.nih.gov/30558493/"],
  ["rest", "Rest between sets", "Nine trials pooled: resting over 60 seconds gave a small edge for growth. Past about 90 seconds there was no clear difference.", "Singer and others. Front Sports Act Living 2024.", "https://pubmed.ncbi.nlm.nih.gov/39205815/"],
  ["vary", "Changing lifts", "Eight studies, 241 young men: some planned variation can help growth and strength. Swapping lifts too often may get in the way.", "Kassiano and others. J Strength Cond Res 2022.", "https://pubmed.ncbi.nlm.nih.gov/35438660/"],
  ["deficit", "Lifting while losing weight", "Eating in a deficit cut the muscle people gained from lifting, but strength gains were about the same. A deficit near 500 calories a day wiped out the gain in lean mass.", "Murphy, Koehler. Scand J Med Sci Sports 2022.", "https://pubmed.ncbi.nlm.nih.gov/34623696/"],
  ["deload", "What an easy week does", "A full week off in the middle of nine weeks made no difference to leg growth, and strength came out a little lower than training straight through.", "Coleman and others. PeerJ 2024.", "https://pubmed.ncbi.nlm.nih.gov/38274324/"],
  ["rebuild", "Rebuilding", "Muscle protein building was up 50 percent 4 hours after heavy lifting, more than double at 24 hours, and close to normal by 36.", "MacDougall and others. Can J Appl Physiol 1995.", "https://pubmed.ncbi.nlm.nih.gov/8563679/"],
  ["hold", "Holding what you built", "After 16 weeks of lifting, young adults kept their muscle for 32 more weeks on a third, or even a ninth, of the work. Older adults needed more.", "Bickel, Cross, Bamman. Med Sci Sports Exerc 2011.", "https://pubmed.ncbi.nlm.nih.gov/21131862/"],
  ["sleep", "Sleep and muscle", "One night with no sleep cut muscle protein building by 18 percent, raised cortisol 21 percent and lowered testosterone 24 percent, in 13 young adults.", "Lamon and others. Physiol Rep 2021.", "https://pubmed.ncbi.nlm.nih.gov/33400856/"],
  ["sleep7", "How much sleep", "Adults should sleep 7 or more hours a night on a regular basis.", "American Academy of Sleep Medicine and Sleep Research Society, 2015.", "https://pubmed.ncbi.nlm.nih.gov/25979105/"],
  ["who", "Cardio and lifting targets", "150 to 300 minutes of moderate activity a week, or 75 to 150 of vigorous, plus muscle strengthening on 2 or more days.", "World Health Organization guidelines, 2020.", "https://pmc.ncbi.nlm.nih.gov/articles/PMC7719906/"],
  ["steps", "Steps", "Across 15 studies and 47,471 adults, the risk of dying kept falling up to about 8,000 to 10,000 steps a day under 60, and 6,000 to 8,000 over 60.", "Paluch and others. Lancet Public Health 2022.", "https://pubmed.ncbi.nlm.nih.gov/35247352/"],
  ["mix", "Cardio with lifting", "Adding cardio to lifting did not hold back muscle size or maximal strength. Explosive strength gained less, most of all when both were done in one session.", "Schumann and others. Sports Med 2022.", "https://pubmed.ncbi.nlm.nih.gov/34757594/"],
  ["sauna", "Sauna", "In 2,315 Finnish men followed for about 20 years, those who used a sauna 4 to 7 times a week had about half the rate of fatal heart and vessel disease of those who went once. A link, not proof the sauna caused it.", "Laukkanen and others. JAMA Intern Med 2015.", "https://pubmed.ncbi.nlm.nih.gov/25705824/"],
  ["bone", "Bone and heavy lifting", "Eight months of heavy lifting with some impact work, twice a week, raised bone density at the spine in 101 women past menopause who had low bone mass.", "Watson and others (LIFTMOR). J Bone Miner Res 2018.", "https://pubmed.ncbi.nlm.nih.gov/28975661/"],
];
