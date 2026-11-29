// Sample menus for dinnerwithcharles.com/sample-menus: past weeks, copied from the menu sheet, so people
// who aren't customers yet can see what a week looks like. Add-ons are left out. Update by hand
// when a new favourite deserves a place.
export const SAMPLE_MENUS = [
  {
    slug: 'japan',
    title: 'A week inspired by Japan',
    when: 'October',
    intro: 'A menu that leans into the flavors of fall, with dishes inspired by our travels through Japan.',
    entrees: [
      { name: 'Miso-Glazed Wild Cod', sides: 'Quinoa · Charred broccoli', description: 'Wild cod marinated in a sweet miso glaze, broiled until caramelized at the edges, served with quinoa and charred broccoli alongside.' },
      { name: 'Japanese Beef Curry', sides: 'Steamed rice · Quick-pickled vegetables', description: 'Tender beef and root vegetables simmered low and slow in a rich, slightly sweet Japanese curry sauce, served over steamed rice with quick-pickled vegetables for brightness.' },
      { name: 'Lemon Rosemary Chicken', sides: 'Warm farro with root vegetables', description: 'Juicy chicken breasts roasted with fresh lemon and fragrant rosemary until golden, served over warm farro with roasted root vegetables.' },
      { name: 'Mushroom Ochazuke with Seared Salmon', sides: 'Toasted rice · Warm dashi', description: 'Mushrooms browned until golden and deeply savory, spooned over toasted white rice with an accent of seared salmon, finished with a pour of warm, fragrant dashi just before you eat.' },
      { name: 'Rigatoni alla Norma', sides: 'Roasted eggplant · Garlic green beans', description: 'Hearty rigatoni tossed with roasted eggplant in a slow-simmered tomato sauce, finished with fresh basil and grated pecorino.' }
    ],
    sides: [
      { name: 'Shaved Cabbage Salad with Miso-Carrot-Ginger Dressing', description: 'Crunchy shaved cabbage with a miso-carrot-ginger dressing and toasted sesame seeds.' },
      { name: 'Sesame Cucumber Salad', description: 'Crisp cucumbers with a garlic-soy sesame dressing and crushed sesame seeds.' },
      { name: 'Market Salad', description: 'Tender greens from whatever’s freshest at the market, with our house balsamic dressing.' }
    ]
  },
  {
    slug: 'november-braises',
    title: 'Slow braises and warm spices',
    when: 'November',
    intro: 'Made for slowing down as the holidays approach: tender braises, warm spices and bright, fresh sides to match. Our most-ordered week so far.',
    entrees: [
      { name: 'Thai Tamarind Salmon', sides: 'Basmati rice · Garlic-lime green beans', description: 'Roasted salmon with basmati rice and garlic-lime green beans, served with a Thai tamarind sauce of ginger, lime and chili.' },
      { name: 'White Wine, Mustard & Leek Braised Chicken Thighs', sides: 'French lentil salad · Vichy carrots', description: 'Tender chicken thighs braised in white wine with Dijon and sweet leeks, with a French lentil salad and classic Vichy carrots.' },
      { name: 'Chile-Lime Chicken Breast', sides: 'Borracho beans · Charred broccoli', description: 'Chicken breast marinated in chile, garlic, cumin and lime, with slow-cooked borracho beans and charred broccoli.' },
      { name: 'Five-Spice Braised Beef', sides: 'Jasmine rice · Bok choy', description: 'Beef chuck braised slowly with soy, ginger, garlic and five-spice until fork-tender, over jasmine rice with bok choy.' },
      { name: 'Penne with Italian Sausage, Butternut Squash & Sage', sides: 'Roasted squash · Crisp sage · Parmesan', description: 'Penne with browned Italian sausage, roasted butternut squash and crisp sage, finished with Parmesan.' }
    ],
    sides: [
      { name: 'Shaved Fennel & Orange Salad', description: 'Crisp shaved fennel and orange segments with briny olives and a persimmon and Japanese knotweed honey dressing.' },
      { name: 'Korean Soybean Sprout Salad', description: 'Soybean sprouts seasoned with toasted sesame oil, garlic and scallion.' },
      { name: 'Market Salad', description: 'Tender greens from whatever’s freshest at the market, with cumin croutons and our house balsamic dressing.' }
    ]
  },
  {
    slug: 'peppercorn-and-portugal',
    title: 'Peppercorn, cognac and a taste of Portugal',
    when: 'November',
    intro: 'The comforts of November: peppercorn and cognac, golden roasted salmon and a taste of Portugal.',
    entrees: [
      { name: 'Honey Mustard Roasted Salmon', sides: 'Smashed baby potatoes · Brussels sprouts', description: 'Salmon with a Dijon-herb crumb finished with honey mustard, with golden-edged smashed baby potatoes and roasted Brussels sprouts with shallots and lemon.' },
      { name: 'Chicken Au Poivre', sides: 'Pommes purée · Garlic spinach', description: 'Peppercorn-crusted chicken breast, seared and draped in a velvety cognac cream sauce, with silken pommes purée and garlic-sautéed spinach.' },
      { name: 'Za’atar Chicken and Rice', sides: 'Cucumber, onion and parsley salad', description: 'Juicy chicken thighs roasted with za’atar over basmati rice, with a fresh cucumber, onion and parsley salad with lemon.' },
      { name: 'Ginger-Scallion Beef', sides: 'Shiitakes · Charred broccoli · Bamboo rice', description: 'Tender sliced flank steak with ginger, scallions and fresh shiitakes, with charred broccoli and bamboo rice.' },
      { name: 'Portuguese Salt Cod Fritters', sides: 'Caldo verde · Aioli · Lemony arugula', description: 'Golden salt cod and potato fritters with lemon-garlic aioli and caldo verde, the Portuguese soup of kale, potato and charred sausage.' }
    ],
    sides: [
      { name: 'Roasted Cauliflower', description: 'Roasted cauliflower with currants, capers and toasted almonds.' },
      { name: 'Roasted Pear & Kale Salad', description: 'Tender kale with golden roasted pear, crumbled blue cheese and maple-candied pecans.' },
      { name: 'Market Salad', description: 'Tender greens from whatever’s freshest at the market, with our house balsamic dressing.' }
    ]
  },
  {
    slug: 'autumn-classics',
    title: 'Chicken Parmesan and other autumn classics',
    when: 'October',
    intro: 'As the days get cooler: a classic chicken Parmesan, slow-braised pork, and a few bright, fragrant dishes to balance it out.',
    entrees: [
      { name: 'Chicken Parmesan', sides: 'Pasta with marinara · White bean salad', description: 'Crisp, golden chicken breast baked with marinara and melted mozzarella and Parmesan, with pasta in marinara sauce and a white bean salad.' },
      { name: 'Chicken Thighs with Olives & Dates', sides: 'Herbed couscous · Roasted squash', description: 'Bone-in charred chicken thighs roasted with briny olives and sweet dates, with herbed couscous and roasted squash.' },
      { name: 'Coconut Lemongrass Salmon', sides: 'Garlicky bok choy · Steamed rice', description: 'Seared salmon in a fragrant coconut sauce with lemongrass, ginger and lime, with garlicky bok choy and steamed rice.' },
      { name: 'Macanese Meatballs', sides: 'Parmesan mash · Roasted fennel', description: 'Inspired by Macau, where Portuguese and Chinese cooking meet: tender beef and pork meatballs seasoned with garlic, soy and five spice, in a savory-sweet sauce over creamy Parmesan mashed potatoes.' },
      { name: 'Tomato & Herb Braised Pork', sides: 'Polenta · Asparagus', description: 'Pork shoulder braised slowly with tomato and fresh herbs until it falls apart, with polenta and asparagus.' }
    ],
    sides: [
      { name: 'Roasted Carrot Salad', description: 'Sweet roasted carrots with pomegranate and feta over greens.' },
      { name: 'Crispy Chickpea & Cucumber Salad', description: 'Crispy chickpeas over crisp mini cucumbers and feta in a creamy avocado, dill and lemon dressing.' },
      { name: 'Market Salad', description: 'Tender greens from whatever’s freshest at the market, with our house balsamic dressing.' }
    ]
  }
]
