// Which BodyParts3D parts go in the body model, and which group each one joins.
// A group is one thing you can tap. Names are matched with "left"/"right" removed.
//   layer   1 muscle · 2 bone · 3 organ · 0 skin
//   chain   which part of the body the group rides on when the model is fitted to your measurements:
//           T trunk · A arm · L leg
//   both    the right half is stored once and mirrored on the phone
export const LAYER = { skin: 0, muscle: 1, bone: 2, organ: 3 };

export const GROUPS = [
  // key, label, layer, chain, both, density (triangles per square metre of surface, in thousands)
  ["skin", "Skin", 0, "S", 0, 7],

  ["chest_upper", "Upper chest", 1, "T", 1, 26],
  ["chest", "Chest", 1, "T", 1, 26],
  ["delt_front", "Front delts", 1, "T", 1, 30],
  ["delt_side", "Side delts", 1, "T", 1, 30],
  ["delt_rear", "Rear delts", 1, "T", 1, 30],
  ["traps_upper", "Upper traps", 1, "T", 1, 24],
  ["traps_mid", "Mid and lower traps", 1, "T", 1, 24],
  ["rhomboids", "Rhomboids", 1, "T", 1, 14],
  ["lats", "Lats", 1, "T", 1, 22],
  ["cuff", "Rotator cuff", 1, "T", 1, 20],
  ["serratus", "Serratus", 1, "T", 1, 24],
  ["biceps", "Biceps", 1, "A", 1, 34],
  ["triceps", "Triceps", 1, "A", 1, 34],
  ["forearms", "Forearms", 1, "A", 1, 34],
  ["abs", "Abs", 1, "T", 1, 30],
  ["obliques", "Obliques", 1, "T", 1, 22],
  ["erectors", "Lower back", 1, "T", 1, 22],
  ["neck", "Neck", 1, "T", 1, 30],
  ["glutes", "Glutes", 1, "T", 1, 24],
  ["abductors", "Side glutes", 1, "T", 1, 22],
  ["hipflex", "Hip flexors", 1, "L", 1, 22],
  ["quads", "Quads", 1, "L", 1, 26],
  ["hams", "Hamstrings", 1, "L", 1, 26],
  ["adductors", "Adductors", 1, "L", 1, 22],
  ["calves", "Calves", 1, "L", 1, 28],
  ["shins", "Shins", 1, "L", 1, 26],
  ["ribs_m", "Rib muscles", 1, "T", 1, 12],
  ["hands_feet", "Hands and feet", 1, "X", 1, 30],
  ["jaw", "Jaw", 1, "T", 1, 24],
  ["tendon", "Tendons", 1, "L", 0, 16],

  ["skull", "Skull", 2, "T", 1, 16],
  ["spine", "Spine", 2, "T", 0, 22],
  ["ribcage", "Rib cage", 2, "T", 1, 18],
  ["girdle", "Shoulder blades and collarbones", 2, "T", 1, 16],
  ["arm_bones", "Arm bones", 2, "A", 1, 16],
  ["hand_bones", "Hand bones", 2, "A", 1, 24],
  ["pelvis", "Pelvis", 2, "T", 1, 16],
  ["leg_bones", "Leg bones", 2, "L", 1, 14],
  ["foot_bones", "Foot bones", 2, "L", 1, 22],

  ["brain", "Brain", 3, "T", 1, 22],
  ["heart", "Heart", 3, "T", 0, 60],
  ["arteries", "Arteries", 3, "V", 0, 40],
  ["lungs", "Lungs", 3, "T", 0, 18],
  ["diaphragm", "Diaphragm", 3, "T", 0, 12],
  ["liver", "Liver", 3, "T", 0, 22],
  ["stomach", "Stomach", 3, "T", 0, 26],
  ["gut", "Intestines", 3, "T", 0, 18],
  ["pancreas", "Pancreas", 3, "T", 0, 40],
  ["spleen", "Spleen", 3, "T", 0, 30],
  ["kidneys", "Kidneys", 3, "T", 0, 40],
  ["adrenals", "Adrenal glands", 3, "T", 0, 60],
  ["bladder", "Bladder", 3, "T", 0, 30],
].map(([key, label, layer, chain, both, density], id) => ({ id, key, label, layer, chain, both: !!both, density: density * 1000 }));

const FINGER = "(thumb|index finger|middle finger|ring finger|little finger)";
const TOE = "(big toe|second toe|third toe|fourth toe|little toe)";

// First match wins. A part that matches nothing is left out of the model.
export const RULES = [
  // ---- muscles
  ["chest_upper", /^clavicular part of pectoralis major$/],
  ["chest", /^(sternocostal|abdominal) part of pectoralis major$/],
  ["delt_front", /^clavicular part of deltoid$/],
  ["delt_side", /^acromial part of deltoid$/],
  ["delt_rear", /^spinal part of deltoid$/],
  ["traps_upper", /^descending part of trapezius$/],
  ["traps_mid", /^(transverse|ascending) part of trapezius$/],
  ["rhomboids", /^rhomboid (major|minor)$/],
  ["lats", /^(latissimus dorsi|teres major)$/],
  ["cuff", /^(infraspinatus muscle|teres minor|supraspinatus|subscapularis)$/],
  ["serratus", /^serratus anterior$/],
  ["biceps", /^((long|short) head of biceps brachii|brachialis|coracobrachialis)$/],
  ["triceps", /^((long|lateral|medial) head of triceps brachii|anconeus)$/],
  ["forearms", /^(brachioradialis|extensor carpi radialis (longus|brevis)|extensor carpi ulnaris|extensor digitorum|extensor digiti minimi|extensor indicis|extensor pollicis (longus|brevis)|abductor pollicis longus|flexor carpi radialis|(humeral|ulnar) head of flexor carpi ulnaris|flexor digitorum (superficialis|profundus)|flexor pollicis longus|palmaris longus|(humeral|ulnar) head of pronator teres|pronator quadratus|supinator)$/],
  ["abs", /^rectus abdominis$/],
  ["obliques", /^external oblique$/],
  ["erectors", /^(iliocostalis (lumborum|thoracis)|longissimus thoracis|spinalis|spinalis thoracis|semispinalis thoracis)$/],
  ["neck", /^(sternocleidomastoid|splenius (capitis|cervicis)|semispinalis (capitis|cervicis)|longissimus (capitis|cervicis)|iliocostalis cervicis|scalenus (anterior|medius|posterior)|levator scapulae|sternohyoid|sternothyroid|thyrohyoid|omohyoid|mylohyoid|digastric)$/],
  ["glutes", /^gluteus maximus$/],
  ["abductors", /^(gluteus (medius|minimus)|tensor fasciae latae)$/],
  ["hipflex", /^(iliacus|psoas major|sartorius)$/],
  ["quads", /^(rectus femoris|vastus (lateralis|medialis|intermedius))$/],
  ["hams", /^((long|short) head of biceps femoris|semitendinosus|semimembranosus)$/],
  ["adductors", /^(adductor (magnus|longus|brevis|minimus)|gracilis|pectineus)$/],
  ["calves", /^((lateral|medial) head of gastrocnemius|soleus|plantaris)$/],
  ["shins", /^(tibialis (anterior|posterior)|fibularis (longus|brevis|tertius)|extensor digitorum longus|extensor hallucis longus|flexor digitorum longus|flexor hallucis longus|popliteus)$/],
  ["ribs_m", /^external intercostal muscle$/],
  ["hands_feet", /^(abductor digiti minimi of (hand|foot)|flexor digiti minimi brevis of (hand|foot)|opponens digiti minimi of (hand|foot)|(first|second|third|fourth) lumbrical of foot|(first|second|third) plantar interosseous of foot|set of (lumbricals|dorsal interossei|palmar interossei) of hand|(oblique|transverse) head of adductor (hallucis|pollicis)|abductor hallucis|abductor pollicis brevis|opponens pollicis|flexor pollicis brevis|superficial head of flexor pollicis brevis|flexor digitorum brevis|flexor accessorius|extensor hallucis brevis|(lateral|medial) head of flexor hallucis brevis)$/],
  ["jaw", /^(superficial part of masseter|temporalis)$/],
  ["tendon", /^(iliotibial tract|calcaneal tendon|linea alba)$/],

  // ---- bones
  ["skull", /^(frontal bone|parietal bone|occipital bone|temporal bone|sphenoid bone|maxilla|mandible|zygomatic bone|nasal bone|(upper|lower) .*tooth)$/],
  ["spine", /^(atlas|axis|(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth) (cervical|thoracic|lumbar) vertebra|sacrum|intervertebral disk.*)$/],
  ["ribcage", /^((first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth) (rib|costal cartilage)|manubrium|body of sternum|xiphoid process)$/],
  ["girdle", /^(clavicle|scapula)$/],
  ["arm_bones", /^(humerus|radius|ulna)$/],
  ["hand_bones", new RegExp(`^(scaphoid|lunate|triquetral|pisiform|trapezium|trapezoid|capitate|hamate|(first|second|third|fourth|fifth) metacarpal bone|(proximal|middle|distal) phalanx of ${FINGER})$`)],
  ["pelvis", /^hip bone$/],
  ["leg_bones", /^(femur|patella|tibia|fibula)$/],
  ["foot_bones", new RegExp(`^(calcaneus|talus|navicular bone of foot|cuboid bone|(medial|intermediate|lateral) cuneiform bone|(first|second|third|fourth|fifth) metatarsal bone|(proximal|middle|distal) phalanx of ${TOE})$`)],

  // ---- organs
  ["brain", /^((?!.*(artery|vein|branch)).* gyrus|occipital lobe|superior parietal lobule|cerebellum|pons|medulla oblongata)$/],
  ["heart", /^wall of (ventricle|atrium)$/],
  ["arteries", /^(ascending aorta|arch of aorta|aortic arch|thoracic aorta|descending thoracic aorta|abdominal aorta|descending aorta|aorta|pulmonary trunk|pulmonary artery|brachiocephalic trunk|brachiocephalic artery|common carotid artery|subclavian artery|axillary artery|brachial artery|common iliac artery|external iliac artery|femoral artery|popliteal artery)$/],
  ["lungs", /^((upper|middle|lower) lobe of lung|trachea|main bronchus)$/],
  ["diaphragm", /^diaphragm$/],
  ["liver", /^(liver|gallbladder)$/],
  ["stomach", /^(stomach|esophagus)$/],
  ["gut", /^(duodenum|(proximal|middle|distal) part of (jejunum|ileum)|(ascending|transverse|descending|sigmoid) colon|rectum)$/],
  ["pancreas", /^pancreas$/],
  ["spleen", /^spleen$/],
  ["kidneys", /^kidney$/],
  ["adrenals", /^adrenal gland$/],
  ["bladder", /^urinary bladder$/],
  ["skin", /^skin$/],
];

// Parts the 4.0 package lacks, taken from release 3.0 (file FMA<id>.stl). Right side only where there are two.
export const FROM_V3 = [
  ["13358", "Right latissimus dorsi"],
  ["13377", "Right rectus abdominis"],
  ["49001", "Superficial part of right masseter"],
  ["49007", "Right temporalis"],
  ["7333", "Upper lobe of right lung"],
  ["7383", "Middle lobe of right lung"],
  ["7337", "Lower lobe of right lung"],
  ["7370", "Upper lobe of left lung"],
  ["7371", "Lower lobe of left lung"],
  ["7197", "Liver"],
];

export const norm = (n) => n.toLowerCase().replace(/\b(left|right)\b/g, "").replace(/\s+/g, " ").trim();
export function groupOf(name) {
  const n = norm(name);
  for (const [g, re] of RULES) if (re.test(n)) return g;
  return null;
}
