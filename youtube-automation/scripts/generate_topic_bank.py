#!/usr/bin/env python3
"""Generate a multi-week topic bank: 7 unique Shorts per day (slots 8am–8pm ET)."""

from __future__ import annotations

import json
from datetime import date, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SLOTS = [8, 10, 12, 14, 16, 18, 20]


def scene_pack(title, voices, h2, s2, h3, s3, h4, s4, graphic="stars"):
    words = title.replace("?", "").split()
    mid = max(1, len(words) // 2)
    headline = (" ".join(words[:mid]) + "\n" + " ".join(words[mid:])).upper() + "?"
    return {
        "youtubeTitle": title,
        "description": f"{title}\n\nNot veterinary advice.\nPetshiwu — petshiwu.com\n#shorts #pets #petcare #petshiwu",
        "tags": "pets,petcare,petshiwu,shorts,dogtips,cattips",
        "voiceLines": voices,
        "scenes": [
            {"bg": "yellow", "pill": "PETSHIWU", "headline": headline, "sub": voices[0], "graphic": graphic},
            {"bg": "cream", "pill": "THE POINT", "pillTone": "green", "headline": h2, "sub": s2, "detail": voices[1], "graphic": "stars"},
            {"bg": "red", "pill": "WATCH", "pillTone": "white", "headline": h3, "sub": s3, "detail": voices[2], "graphic": "warning"},
            {"bg": "navy", "pill": "THE RULE", "pillTone": "yellow", "headline": h4, "sub": s4, "detail": voices[3], "graphic": "stars"},
            {"bg": "navy", "endCard": True},
        ],
    }


BASES = [
    ("dog-eats-grass", scene_pack(
        "Your dog eats grass then throws up? Here's why",
        ["Your dog eats grass, then throws up?", "Often it's just clearing their stomach.", "Worry if it keeps happening, or there's blood.", "One episode? Usually fine. Watch them."],
        "OFTEN\nNORMAL", "They're clearing their stomach.", "IT WON'T\nSTOP", "Or there's blood. Or they act sick.", "ONE\nEPISODE", "Usually fine. Watch them.", "grass")),
    ("dogs-blueberries", scene_pack(
        "Can dogs eat blueberries?",
        ["Can dogs eat blueberries?", "Yes. A few are fine.", "Skip if they have kidney issues.", "Keep it as a treat, not a meal."],
        "YES", "A few are fine.", "KIDNEY\nISSUES", "Ask your vet first.", "A FEW", "Treat only — not a meal.", "berry")),
    ("cats-melon", scene_pack(
        "Can cats eat melon?",
        ["Can cats eat melon?", "Weirdly, many cats love it.", "Flesh only. No rind. No seeds.", "Tiny taste. Not a meal."],
        "YES", "A tiny taste of the flesh.", "RIND &\nSEEDS", "Those are the problem.", "TINY\nTASTE", "Not a meal.", "melon")),
    ("dogs-xylitol-gum", scene_pack(
        "Sugar-free gum can kill a dog",
        ["Sugar-free gum can kill a dog.", "The danger is xylitol.", "It can drop blood sugar in minutes.", "Call your vet or poison control now."],
        "XYLITOL", "Also in some mints and peanut butters.", "MINUTES\nMATTER", "Blood sugar can crash fast.", "CALL\nNOW", "Don't wait for symptoms.", "warning")),
    ("cats-tinsel", scene_pack(
        "Tinsel is a surgeon's bill for your cat",
        ["Tinsel is a surgeon's bill for your cat.", "Cats think it's a toy. It's not.", "Never pull it from their mouth.", "Call your vet if they swallowed some."],
        "LINEAR\nDANGER", "It can bunch the intestines.", "DON'T\nPULL IT", "That can make the injury worse.", "SKIP\nTINSEL", "Or keep it far from cats.", "warning")),
    ("dogs-watermelon", scene_pack(
        "Can dogs eat watermelon?",
        ["Can dogs eat watermelon?", "Yes. A few ripe cubes.", "No rind. No seeds.", "Frozen cubes make a cool treat."],
        "YES", "A few ripe cubes.", "RIND &\nSEEDS", "Those are the problem.", "A FEW\nCUBES", "Treat only — not a meal.", "melon")),
    ("dogs-bananas", scene_pack(
        "Can dogs eat bananas?",
        ["Can dogs eat bananas?", "Yes. A few ripe slices.", "The peel? No. It can block the gut.", "Two or three slices. That's it."],
        "YES", "A few ripe slices.", "THE PEEL", "It can block the gut.", "2–3\nSLICES", "Not the whole banana.", "banana")),
    ("dogs-green-beans", scene_pack("Can dogs eat green beans?", ["Can dogs eat green beans?", "Yes. Plain and cooked is best.", "No salt. No onion seasoning.", "A few as a treat is fine."], "YES", "Plain green beans.", "SEASONING", "Salt and onion are the problem.", "A FEW", "Treat only.")),
    ("dogs-cheese", scene_pack("Can dogs eat cheese?", ["Can dogs eat cheese?", "Only a small plain piece.", "Most dogs are lactose intolerant.", "Treat only. Not a meal."], "SMALL\nPIECE", "Plain cheese only.", "TOO MUCH", "Upset stomach is common.", "TINY", "Treat only.")),
    ("dogs-eggs", scene_pack("Can dogs eat eggs?", ["Can dogs eat eggs?", "Yes. Cooked is safer.", "Skip raw egg as a habit.", "Plain scrambled is fine."], "YES", "Cooked eggs are fine.", "RAW HABIT", "Skip raw as a daily thing.", "COOKED", "Plain. No butter overload.")),
    ("dogs-carrots", scene_pack("Can dogs eat carrots?", ["Can dogs eat carrots?", "Yes. Crunchy and low calorie.", "Skip candy-coated treats.", "A few sticks are fine."], "YES", "Great crunchy snack.", "CANDY COAT", "Skip sugary coatings.", "A FEW", "Treat only.")),
    ("dogs-apple", scene_pack("Can dogs eat apples?", ["Can dogs eat apples?", "Yes. Flesh only.", "No seeds. No core.", "A few slices are fine."], "YES", "Apple flesh is fine.", "SEEDS", "Seeds are the problem.", "SLICES", "No core. No seeds.")),
    ("dogs-peanut-butter", scene_pack("Is peanut butter safe for dogs?", ["Is peanut butter safe for dogs?", "Only if it has no xylitol.", "Check the label every time.", "A thin smear is enough."], "CHECK\nLABEL", "Xylitol is the danger.", "XYLITOL", "Some brands hide it.", "THIN\nSMEAR", "Treat only.")),
    ("cats-pumpkin", scene_pack("Can cats eat pumpkin?", ["Can cats eat pumpkin?", "Plain pumpkin can help tummies.", "Not pumpkin pie filling.", "A spoon is plenty."], "YES", "Plain canned pumpkin.", "PIE FILLING", "Spices are the problem.", "A SPOON", "Not a meal.")),
    ("dogs-pumpkin", scene_pack("Can dogs eat pumpkin?", ["Can dogs eat pumpkin?", "Yes. Plain pumpkin.", "Not pie filling.", "A spoon or two is plenty."], "YES", "Plain pumpkin helps many dogs.", "PIE MIX", "Sugar and spices — skip.", "1–2\nSPOONS", "Ask vet for diarrhea use.")),
    ("dogs-rice", scene_pack("Can dogs eat rice?", ["Can dogs eat rice?", "Yes. Plain cooked rice.", "Helpful for mild upset.", "Not the whole diet forever."], "YES", "Plain white rice is fine.", "SEASONED", "No garlic onion butter piles.", "PLAIN", "Short-term helper food.")),
    ("dogs-chicken", scene_pack("Is plain chicken safe for dogs?", ["Is plain chicken safe for dogs?", "Yes. Cooked and boneless.", "No skin grease overload.", "Great bland diet base."], "YES", "Cooked boneless chicken.", "BONES", "Cooked bones can splinter.", "PLAIN", "No heavy seasoning.")),
    ("cats-fish-daily", scene_pack("Can cats eat fish every day?", ["Can cats eat fish every day?", "Not as the only food.", "Variety matters for cats.", "Treat fish, don't live on it."], "TREAT", "Fish is fine sometimes.", "EVERY DAY", "Balance gets thrown off.", "ROTATE", "Complete cat food first.")),
    ("dogs-grapes", scene_pack("How many grapes can hurt a dog?", ["How many grapes can hurt a dog?", "Even one can be serious.", "Raisins too.", "Call your vet if they ate any."], "EVEN\nONE", "Dose is unpredictable.", "RAISINS", "Same danger family.", "CALL\nVET", "Don't wait and see.", "warning")),
    ("dogs-chocolate", scene_pack("Why dark chocolate is worse for dogs", ["Why is dark chocolate worse for dogs?", "More theobromine.", "Darker means more danger.", "Call poison control if they ate some."], "DARKER\n= WORSE", "More theobromine.", "ANY AMOUNT", "Size and type both matter.", "CALL\nNOW", "Bring the wrapper if you can.", "warning")),
    ("dogs-onion-powder", scene_pack("Onion powder is worse than fresh onion", ["Onion powder is worse than fresh onion.", "It's concentrated.", "Garlic powder too.", "Check broths and baby food."], "POWDER", "More concentrated danger.", "HIDDEN", "In broths and leftovers.", "SKIP", "Onion and garlic family.", "warning")),
    ("dogs-xylitol-pb", scene_pack("Check peanut butter for xylitol tonight", ["Check your peanut butter tonight.", "Some brands use xylitol.", "It can crash a dog's blood sugar.", "If the label says xylitol, trash that jar for dogs."], "READ\nLABEL", "Xylitol hides in some jars.", "MINUTES", "Blood sugar can crash fast.", "SAFE JAR", "Only xylitol-free for dogs.", "warning")),
    ("cats-milk", scene_pack("Why cats love milk but shouldn't drink it", ["Why do cats love milk?", "Most adult cats are lactose intolerant.", "That tummy upset is real.", "Water first. Always."], "LOVE IT", "Instinct says yes.", "LACTOSE", "Most adult cats can't handle it.", "SKIP", "Water first. Always.")),
    ("dogs-ice-water", scene_pack("Does ice water give dogs bloat?", ["Does ice water give dogs bloat?", "That's mostly a myth.", "Real bloat risk is gulping air.", "Slow feeder bowls help more."], "MYTH", "Ice water isn't the main villain.", "REAL RISK", "Fast eating and gulping air.", "SLOW\nDOWN", "Pace meals. Watch big breeds.")),
    ("dogs-road-salt", scene_pack("Road salt burns dog paws", ["Road salt burns dog paws.", "Wipe paws after walks.", "Booties help in winter.", "Watch for licking and limping."], "WINTER", "Salt and ice melt sting.", "WIPE PAWS", "After every salted walk.", "BOOTIES", "Or pet-safe paw balm.", "warning")),
    ("dogs-antifreeze", scene_pack("Antifreeze tastes sweet and kills pets fast", ["Antifreeze tastes sweet.", "And it kills pets fast.", "Clean spills immediately.", "Call poison control if licked."], "SWEET", "Pets seek the taste.", "FAST", "This is an emergency toxin.", "CLEAN", "No puddles in the garage.", "warning")),
    ("cats-lilies", scene_pack("One lily can shut down a cat's kidneys", ["One lily can shut down a cat's kidneys.", "Pollen and water count too.", "No lilies in a cat house.", "Call a vet if exposed."], "ONE LILY", "Extremely toxic to cats.", "POLLEN", "Even a brush of pollen matters.", "BAN THEM", "Pick safer flowers.", "warning")),
    ("dogs-rawhide", scene_pack("Is rawhide safe for your dog?", ["Is rawhide safe for your dog?", "Choking and blockages happen.", "Pick digestible chews instead.", "Size the chew to the dog."], "RISKY", "Choke and blockage risk.", "BETTER", "Digestible dental chews.", "SUPERVISE", "Any chew needs watching.", "warning")),
    ("dogs-cooked-bones", scene_pack("Never give your dog a cooked bone", ["Never give your dog a cooked bone.", "They splinter.", "Holiday leftovers are the trap.", "Skip cooked bones. Ever."], "COOKED", "Splinter danger.", "LEFTOVERS", "Holiday tables are risky.", "SKIP", "No cooked bones. Ever.", "warning")),
    ("cats-essential-oils", scene_pack("Are essential oils worse for cats?", ["Are essential oils worse for cats?", "Yes. Far worse.", "Diffusers still count.", "If unsure, don't diffuse near pets."], "CATS", "They can't process many oils.", "DIFFUSERS", "Airborne still matters.", "SKIP", "Or keep pets out of the room.", "warning")),
    ("dogs-bread-dough", scene_pack("Bread dough can make a dog drunk", ["Bread dough can make a dog drunk.", "It ferments in a warm stomach.", "Alcohol and bloat risk.", "This is an ER visit."], "RISING\nDOUGH", "Ferments inside them.", "ALCOHOL", "And painful gas.", "ER", "Call your vet now.", "warning")),
    ("dogs-toothpaste", scene_pack("Never use your toothpaste on a dog", ["Never use your toothpaste on a dog.", "Xylitol shows up in some pastes.", "Use dog toothpaste only.", "Daily brushing still helps."], "HUMAN\nPASTE", "Can contain xylitol.", "DOG PASTE", "Made for pets.", "BRUSH", "Gentle and short sessions.", "warning")),
    ("dogs-hot-car", scene_pack("A parked car can kill a dog in minutes", ["A parked car can kill a dog in minutes.", "Crack windows don't fix it.", "Heat climbs fast inside.", "Leave them home."], "MINUTES", "Cabin heat spikes fast.", "MYTH", "Cracked windows are not enough.", "HOME", "Best seat is not the car.", "warning")),
    ("cats-string", scene_pack("Never pull string from a cat's mouth", ["Never pull string from a cat's mouth.", "Linear objects are surgical risks.", "Ribbon and floss too.", "Call your vet instead."], "STRING", "Looks like a toy.", "LINEAR", "Can injure intestines.", "DON'T PULL", "Get veterinary help.", "warning")),
    ("dogs-water", scene_pack("How much water should your dog drink?", ["How much water should your dog drink?", "About an ounce per pound a day.", "Sudden changes matter more.", "Call a vet for extreme thirst."], "RULE", "About one ounce per pound.", "WATCH", "Sudden jumps mean something.", "VET", "Extreme thirst needs a check.")),
]


def main():
    start = date(2026, 11, 10)
    days = 30
    out = []
    n = len(BASES)
    for d in range(days):
        day = (start + timedelta(days=d)).isoformat()
        # rotate window of 7 distinct bases per day
        start_i = (d * 7) % n
        chosen = []
        i = start_i
        while len(chosen) < 7:
            bid, payload = BASES[i % n]
            i += 1
            if bid in {c[0] for c in chosen}:
                continue
            chosen.append((bid, payload))
        for slot, (hour, (bid, payload)) in enumerate(zip(SLOTS, chosen)):
            item = json.loads(json.dumps(payload))
            item.update({
                "id": f"{bid}-{day}-s{slot}",
                "baseId": bid,
                "date": day,
                "slot": slot,
                "hourEt": hour,
            })
            out.append(item)

    path = ROOT / "content" / "topics.json"
    path.write_text(json.dumps(out, indent=2))
    print(json.dumps({"topics": len(out), "days": days, "perDay": 7, "hoursEt": SLOTS, "file": str(path)}))


if __name__ == "__main__":
    main()
