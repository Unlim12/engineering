(function (factory) {
  "use strict";

  var api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () {
        api.start();
      });
    } else {
      api.start();
    }
  }
})(function () {
  "use strict";

  var PROFILE_IDS = ["automation", "integration", "leadership", "development", "ai"];
  var started = false;

  function parseFocus(search) {
    var source = String(search || "");
    if (source.charAt(0) === "?") source = source.slice(1);
    var params = new URLSearchParams(source);
    var seen = new Set();
    var values = [];
    params.getAll("focus").forEach(function (part) {
      String(part).split(",").forEach(function (piece) {
        var id = piece.trim().toLowerCase();
        if (!id || seen.has(id)) return;
        seen.add(id);
        values.push(id);
      });
    });
    return values;
  }

  function sameList(left, right) {
    return Array.isArray(left) && Array.isArray(right) && left.length === right.length && left.every(function (value, index) {
      return value === right[index];
    });
  }

  function isPermutation(order, expected) {
    if (!Array.isArray(order) || order.length !== expected.length) return false;
    var seen = new Set(order);
    return seen.size === expected.length && expected.every(function (id) {
      return seen.has(id);
    });
  }

  function plainText(value) {
    return typeof value === "string" && value.trim() !== "" && value.indexOf("<") === -1 && value.indexOf(">") === -1;
  }

  function isKnownList(order, allowed) {
    if (!Array.isArray(order) || !order.length) return false;
    var seen = new Set();
    return order.every(function (id) {
      if (typeof id !== "string" || seen.has(id) || allowed.indexOf(id) === -1) return false;
      seen.add(id);
      return true;
    });
  }

  function uniqueGroups(cardIds, cardsById) {
    var seen = new Set();
    return cardIds.every(function (id) {
      var card = cardsById.get(id);
      if (!card || !Array.isArray(card.groups) || !card.groups.length) return false;
      return card.groups.every(function (group) {
        if (typeof group !== "string" || seen.has(group)) return false;
        seen.add(group);
        return true;
      });
    });
  }

  function validateConfig(config, domIds) {
    if (!config || config.schemaVersion !== 3 || !config.weighting || !config.entitySets || !config.presentation || !config.experienceDetails || !Array.isArray(config.profiles)) {
      return null;
    }
    if (config.weighting.primaryProfileCoefficient !== 2 || config.weighting.additionalProfileCoefficient !== 1 || config.weighting.tieBreak !== "universal-order") {
      return null;
    }
    if (config.presentation.maxMain !== 6 || !Array.isArray(config.presentation.cards) || !Array.isArray(config.presentation.combinations)) {
      return null;
    }
    if (!domIds || !domIds.sources || !domIds.groups || !domIds.details) return null;
    if (!sameList(config.entitySets.cases, domIds.cases) || !sameList(config.entitySets.skills, domIds.skills) || !sameList(config.entitySets.achievements, domIds.achievements) || !sameList(config.entitySets.specializations, domIds.specializations)) {
      return null;
    }
    var cardsById = new Map();
    var cardIds = config.presentation.cards.map(function (card) {
      return card && card.id;
    });
    if (!sameList(cardIds, domIds.specializations)) return null;
    var cardsValid = config.presentation.cards.every(function (card) {
      if (!card || cardsById.has(card.id) || !plainText(card.group) || !Array.isArray(card.groups) || card.groups[0] !== card.group) return false;
      if (!sameList(card.sources, domIds.sources[card.id]) || !sameList(card.groups, domIds.groups[card.id])) return false;
      if (!card.sources.every(plainText) || !card.groups.every(plainText)) return false;
      cardsById.set(card.id, card);
      return true;
    });
    if (!cardsValid) return null;
    var combinationsValid = config.presentation.combinations.every(function (combination) {
      if (!combination || !isKnownList(combination.focus, PROFILE_IDS) || !Array.isArray(combination.extra)) return false;
      var listed = combination.main.concat(combination.extra);
      if (!isKnownList(combination.main, cardIds) || !isKnownList(listed, cardIds)) return false;
      if (combination.main.length > config.presentation.maxMain) return false;
      return uniqueGroups(combination.main, cardsById) && uniqueGroups(listed, cardsById);
    });
    if (!combinationsValid) return null;
    var detailNames = Object.keys(config.experienceDetails);
    if (!sameList(detailNames, Object.keys(domIds.details))) return null;
    var detailsValid = detailNames.every(function (jobId) {
      var spec = config.experienceDetails[jobId];
      if (!spec || !sameList(spec.ids, domIds.details[jobId]) || !spec.order) return false;
      return PROFILE_IDS.every(function (id) {
        return isPermutation(spec.order[id], spec.ids);
      });
    });
    if (!detailsValid) return null;
    var byId = new Map();
    config.profiles.forEach(function (profile) {
      if (!profile || typeof profile.id !== "string" || byId.has(profile.id)) return;
      if (!plainText(profile.label) || !plainText(profile.role) || !plainText(profile.summary)) return;
      if (!isPermutation(profile.caseOrder, domIds.cases) || !isPermutation(profile.skillOrder, domIds.skills) || !isPermutation(profile.achievementOrder, domIds.achievements)) {
        return;
      }
      if (!isKnownList(profile.casePriority, domIds.cases) || !sameList(profile.caseOrder.slice(0, profile.casePriority.length), profile.casePriority)) return;
      if (!isKnownList(profile.specializationOrder, cardIds) || !uniqueGroups(profile.specializationOrder, cardsById)) return;
      byId.set(profile.id, profile);
    });
    var complete = PROFILE_IDS.every(function (id) {
      return byId.has(id);
    }) && byId.size === PROFILE_IDS.length;
    return complete ? byId : null;
  }

  function prioritize(universalOrder, rankedLists, coefficients) {
    var count = universalOrder.length;
    var originalIndex = new Map(universalOrder.map(function (id, index) {
      return [id, index];
    }));
    var scores = new Map(universalOrder.map(function (id) {
      return [id, 0];
    }));
    rankedLists.forEach(function (order, listIndex) {
      var coefficient = coefficients[listIndex];
      order.forEach(function (id, position) {
        if (!scores.has(id)) return;
        var rank = position + 1;
        scores.set(id, scores.get(id) + (count + 1 - rank) * coefficient);
      });
    });
    return universalOrder.slice().sort(function (left, right) {
      var delta = scores.get(right) - scores.get(left);
      if (delta !== 0) return delta;
      return originalIndex.get(left) - originalIndex.get(right);
    });
  }

  function selectCaseGroups(weightedOrder, selectedProfiles) {
    var relevant = new Set();
    selectedProfiles.forEach(function (profile) {
      profile.casePriority.forEach(function (id) { relevant.add(id); });
    });
    var main = [];
    var extra = [];
    weightedOrder.forEach(function (id) {
      if (relevant.has(id)) main.push(id);
      else extra.push(id);
    });
    return { main: main, extra: extra };
  }

  function selectCards(presentation, selectedProfiles) {
    var cardsById = new Map(presentation.cards.map(function (card) {
      return [card.id, card];
    }));
    var profileIds = selectedProfiles.map(function (profile) {
      return profile.id;
    });
    var curated = presentation.combinations.find(function (combination) {
      return sameList(combination.focus, profileIds);
    });
    if (curated) return { main: curated.main.slice(), extra: curated.extra.slice() };
    var seen = new Set();
    var chosen = [];
    selectedProfiles.forEach(function (profile) {
      profile.specializationOrder.forEach(function (cardId) {
        var card = cardsById.get(cardId);
        if (!card || card.groups.some(function (group) { return seen.has(group); })) return;
        card.groups.forEach(function (group) { seen.add(group); });
        chosen.push(cardId);
      });
    });
    return {
      main: chosen.slice(0, presentation.maxMain),
      extra: chosen.slice(presentation.maxMain)
    };
  }

  function attributeList(nodes, name) {
    return nodes.map(function (node) {
      return node.getAttribute(name);
    });
  }

  function unique(values) {
    return values.every(Boolean) && new Set(values).size === values.length;
  }

  function readDom(doc) {
    var role = doc.querySelector("[data-focus-role]");
    var summary = doc.querySelector("[data-focus-summary]");
    var cases = Array.prototype.slice.call(doc.querySelectorAll("[data-case]"));
    var skills = Array.prototype.slice.call(doc.querySelectorAll("[data-skill]"));
    var achievements = Array.prototype.slice.call(doc.querySelectorAll("[data-achievement]"));
    var specializations = Array.prototype.slice.call(doc.querySelectorAll("[data-specialization]"));
    var usefulMore = doc.querySelector(".useful-more");
    var caseParent = doc.querySelector("[data-case-main]");
    var otherDetails = doc.querySelector("[data-other-cases]");
    var otherList = doc.querySelector("[data-other-list]");
    if (!role || !summary || !cases.length || !skills.length || !achievements.length || !specializations.length || !usefulMore || !caseParent || !otherDetails || !otherList) return null;
    var skillParent = skills[0].parentElement;
    var achievementParent = achievements[0].parentElement;
    var specializationParent = specializations[0].parentElement;
    if (!skillParent || !achievementParent || !specializationParent) return null;
    if (otherList.parentElement !== otherDetails) return null;
    if (cases.some(function (node) { return node.parentElement !== caseParent && node.parentElement !== otherList; })) return null;
    if (skills.some(function (node) { return node.parentElement !== skillParent; })) return null;
    if (achievements.some(function (node) { return node.parentElement !== achievementParent; })) return null;
    if (specializations.some(function (node) { return node.parentElement !== specializationParent; })) return null;
    if (usefulMore.parentElement !== specializationParent) return null;
    var details = {};
    var detailParents = Array.prototype.slice.call(doc.querySelectorAll("[data-job-details]"));
    detailParents.forEach(function (parent) {
      var id = parent.getAttribute("data-job-details");
      var items = Array.prototype.slice.call(parent.querySelectorAll("[data-detail]"));
      if (!id || details[id] || items.some(function (node) { return node.parentElement !== parent; })) return;
      details[id] = { parent: parent, items: items };
    });
    if (Object.keys(details).length !== detailParents.length) return null;
    var detailIds = {};
    Object.keys(details).forEach(function (id) {
      detailIds[id] = attributeList(details[id].items, "data-detail");
    });
    var ids = {
      cases: attributeList(cases, "data-case"),
      skills: attributeList(skills, "data-skill"),
      achievements: attributeList(achievements, "data-achievement"),
      specializations: attributeList(specializations, "data-specialization"),
      sources: {},
      groups: {},
      details: detailIds
    };
    specializations.forEach(function (node) {
      var id = node.getAttribute("data-specialization");
      ids.sources[id] = (node.getAttribute("data-sources") || "").split(" ").filter(Boolean);
      ids.groups[id] = (node.getAttribute("data-groups") || "").split(" ").filter(Boolean);
    });
    if (!unique(ids.cases) || !unique(ids.skills) || !unique(ids.achievements) || !unique(ids.specializations)) return null;
    if (Object.keys(detailIds).some(function (id) { return !unique(detailIds[id]); })) return null;
    return {
      role: role,
      summary: summary,
      cases: cases,
      skills: skills,
      achievements: achievements,
      specializations: specializations,
      usefulMore: usefulMore,
      otherDetails: otherDetails,
      otherList: otherList,
      details: details,
      caseParent: caseParent,
      skillParent: skillParent,
      achievementParent: achievementParent,
      specializationParent: specializationParent,
      ids: ids
    };
  }

  function reorder(parent, nodes) {
    var fragment = document.createDocumentFragment();
    nodes.forEach(function (node) {
      fragment.appendChild(node);
    });
    parent.appendChild(fragment);
  }

  function nodesInOrder(nodes, ids, attributeName) {
    return ids.map(function (id) {
      return nodes.find(function (node) {
        return node.getAttribute(attributeName) === id;
      });
    });
  }

  function placeCases(dom, mainNodes, extraNodes) {
    var mainFragment = document.createDocumentFragment();
    mainNodes.forEach(function (node) { mainFragment.appendChild(node); });
    dom.caseParent.appendChild(mainFragment);
    var extraFragment = document.createDocumentFragment();
    extraNodes.forEach(function (node) { extraFragment.appendChild(node); });
    dom.otherList.appendChild(extraFragment);
    dom.otherDetails.hidden = extraNodes.length === 0;
    dom.otherDetails.open = false;
  }

  function placeUseful(dom, mainNodes, extraNodes, hiddenNodes) {
    var fragment = document.createDocumentFragment();
    mainNodes.forEach(function (node) {
      node.hidden = false;
      node.removeAttribute("data-tier");
      fragment.appendChild(node);
    });
    dom.usefulMore.hidden = extraNodes.length === 0;
    fragment.appendChild(dom.usefulMore);
    extraNodes.forEach(function (node) {
      node.hidden = false;
      node.setAttribute("data-tier", "extra");
      fragment.appendChild(node);
    });
    hiddenNodes.forEach(function (node) {
      node.hidden = true;
      node.removeAttribute("data-tier");
      fragment.appendChild(node);
    });
    dom.specializationParent.appendChild(fragment);
  }

  function restoreFocus(active) {
    if (!active || active === document.body || active === document.documentElement || !document.contains(active)) return;
    if (document.activeElement === active || typeof active.focus !== "function") return;
    active.focus({ preventScroll: true });
  }

  function applyTargeting(dom, profile, orders, placement) {
    var active = document.activeElement;
    var snapshot = {
      role: dom.role.textContent,
      summary: dom.summary.textContent,
      cases: dom.cases.slice(),
      skills: dom.skills.slice(),
      achievements: dom.achievements.slice(),
      gridChildren: Array.prototype.slice.call(dom.specializationParent.children),
      specializationHidden: dom.specializations.map(function (node) { return node.hidden; }),
      specializationTier: dom.specializations.map(function (node) { return node.getAttribute("data-tier"); }),
      labelHidden: dom.usefulMore.hidden,
      otherHidden: dom.otherDetails.hidden,
      otherOpen: dom.otherDetails.open,
      details: Object.keys(dom.details).map(function (id) {
        return { id: id, parent: dom.details[id].parent, items: dom.details[id].items.slice() };
      })
    };
    try {
      dom.role.textContent = profile.role;
      dom.summary.textContent = profile.summary;
      placeCases(dom, orders.mainCases, orders.extraCases);
      reorder(dom.skillParent, orders.skills);
      reorder(dom.achievementParent, orders.achievements);
      placeUseful(dom, placement.main, placement.extra, placement.hidden);
      placement.details.forEach(function (plan) {
        reorder(plan.parent, plan.nodes);
      });
      restoreFocus(active);
      return true;
    } catch (error) {
      dom.role.textContent = snapshot.role;
      dom.summary.textContent = snapshot.summary;
      reorder(dom.caseParent, snapshot.cases);
      dom.otherDetails.hidden = snapshot.otherHidden;
      dom.otherDetails.open = snapshot.otherOpen;
      reorder(dom.skillParent, snapshot.skills);
      reorder(dom.achievementParent, snapshot.achievements);
      reorder(dom.specializationParent, snapshot.gridChildren);
      dom.specializations.forEach(function (node, index) {
        node.hidden = snapshot.specializationHidden[index];
        if (snapshot.specializationTier[index]) node.setAttribute("data-tier", snapshot.specializationTier[index]);
        else node.removeAttribute("data-tier");
      });
      dom.usefulMore.hidden = snapshot.labelHidden;
      snapshot.details.forEach(function (plan) {
        reorder(plan.parent, plan.items);
      });
      restoreFocus(active);
      return false;
    }
  }

  async function start(options) {
    if (started) return { applied: false, reason: "already-started" };
    started = true;
    var search = options && Object.prototype.hasOwnProperty.call(options, "search") ? options.search : window.location.search;
    var tokens = parseFocus(search);
    if (!tokens.length) return { applied: false, reason: "no-focus" };

    var dom = readDom(document);
    if (!dom) return { applied: false, reason: "dom" };

    var config;
    try {
      var base = options && options.baseUrl ? options.baseUrl : document.baseURI;
      var url = new URL("config/focus-profiles.json", base);
      var response = await fetch(url, { credentials: "omit" });
      if (!response.ok) return { applied: false, reason: "config-http" };
      config = await response.json();
    } catch (error) {
      return { applied: false, reason: "config-load" };
    }

    var profilesById = validateConfig(config, dom.ids);
    if (!profilesById) return { applied: false, reason: "config-invalid" };
    var selected = tokens.map(function (id) {
      return profilesById.get(id);
    }).filter(Boolean);
    if (!selected.length) return { applied: false, reason: "no-valid-profile" };

    var coefficients = selected.map(function (profile, index) {
      return index === 0 ? config.weighting.primaryProfileCoefficient : config.weighting.additionalProfileCoefficient;
    });
    var caseOrder = prioritize(dom.ids.cases, selected.map(function (profile) { return profile.caseOrder; }), coefficients);
    var caseGroups = selectCaseGroups(caseOrder, selected);
    var skillOrder = prioritize(dom.ids.skills, selected.map(function (profile) { return profile.skillOrder; }), coefficients);
    var achievementOrder = prioritize(dom.ids.achievements, selected.map(function (profile) { return profile.achievementOrder; }), coefficients);
    var mainCaseNodes = nodesInOrder(dom.cases, caseGroups.main, "data-case");
    var extraCaseNodes = nodesInOrder(dom.cases, caseGroups.extra, "data-case");
    var skillNodes = nodesInOrder(dom.skills, skillOrder, "data-skill");
    var achievementNodes = nodesInOrder(dom.achievements, achievementOrder, "data-achievement");
    var cardSelection = selectCards(config.presentation, selected);
    var mainNodes = nodesInOrder(dom.specializations, cardSelection.main, "data-specialization");
    var extraNodes = nodesInOrder(dom.specializations, cardSelection.extra, "data-specialization");
    var visible = new Set(cardSelection.main.concat(cardSelection.extra));
    var hiddenNodes = dom.specializations.filter(function (node) {
      return !visible.has(node.getAttribute("data-specialization"));
    });
    var detailPlans = Object.keys(dom.details).map(function (jobId) {
      var order = config.experienceDetails[jobId].order[selected[0].id];
      return {
        parent: dom.details[jobId].parent,
        nodes: nodesInOrder(dom.details[jobId].items, order, "data-detail")
      };
    });
    if (mainCaseNodes.indexOf(undefined) !== -1 || extraCaseNodes.indexOf(undefined) !== -1 || skillNodes.indexOf(undefined) !== -1 || achievementNodes.indexOf(undefined) !== -1 || mainNodes.indexOf(undefined) !== -1 || extraNodes.indexOf(undefined) !== -1 || detailPlans.some(function (plan) { return plan.nodes.indexOf(undefined) !== -1; })) {
      return { applied: false, reason: "dom-mismatch" };
    }

    var applied = applyTargeting(dom, selected[0], {
      mainCases: mainCaseNodes,
      extraCases: extraCaseNodes,
      skills: skillNodes,
      achievements: achievementNodes
    }, {
      main: mainNodes,
      extra: extraNodes,
      hidden: hiddenNodes,
      details: detailPlans
    });
    if (!applied) return { applied: false, reason: "apply" };
    return {
      applied: true,
      profiles: selected.map(function (profile) { return profile.id; }),
      caseOrder: caseOrder,
      skillOrder: skillOrder,
      achievementOrder: achievementOrder,
      cards: cardSelection,
      caseGroups: caseGroups
    };
  }

  return {
    parseFocus: parseFocus,
    prioritize: prioritize,
    selectCards: selectCards,
    selectCaseGroups: selectCaseGroups,
    validateConfig: validateConfig,
    start: start
  };
});
