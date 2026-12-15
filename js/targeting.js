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

  function validateConfig(config, domIds) {
    if (!config || config.schemaVersion !== 2 || !config.weighting || !config.entitySets || !Array.isArray(config.profiles)) {
      return null;
    }
    if (config.weighting.primaryProfileCoefficient !== 2 || config.weighting.additionalProfileCoefficient !== 1 || config.weighting.tieBreak !== "universal-order") {
      return null;
    }
    if (!sameList(config.entitySets.cases, domIds.cases) || !sameList(config.entitySets.skills, domIds.skills) || !sameList(config.entitySets.achievements, domIds.achievements) || !sameList(config.entitySets.specializations, domIds.specializations)) {
      return null;
    }
    var byId = new Map();
    config.profiles.forEach(function (profile) {
      if (!profile || typeof profile.id !== "string" || byId.has(profile.id)) return;
      if (!plainText(profile.label) || !plainText(profile.role) || !plainText(profile.summary)) return;
      if (!isPermutation(profile.caseOrder, domIds.cases) || !isPermutation(profile.skillOrder, domIds.skills) || !isPermutation(profile.achievementOrder, domIds.achievements)) {
        return;
      }
      if (!isKnownList(profile.specializationOrder, domIds.specializations)) return;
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
    var notes = Array.prototype.slice.call(doc.querySelectorAll("[data-experience-note]"));
    if (!role || !summary || !cases.length || !skills.length || !achievements.length || !specializations.length) return null;
    var caseParent = cases[0].parentElement;
    var skillParent = skills[0].parentElement;
    var achievementParent = achievements[0].parentElement;
    var specializationParent = specializations[0].parentElement;
    if (!caseParent || !skillParent || !achievementParent || !specializationParent) return null;
    if (cases.some(function (node) { return node.parentElement !== caseParent; })) return null;
    if (skills.some(function (node) { return node.parentElement !== skillParent; })) return null;
    if (achievements.some(function (node) { return node.parentElement !== achievementParent; })) return null;
    if (specializations.some(function (node) { return node.parentElement !== specializationParent; })) return null;
    var ids = {
      cases: attributeList(cases, "data-case"),
      skills: attributeList(skills, "data-skill"),
      achievements: attributeList(achievements, "data-achievement"),
      specializations: attributeList(specializations, "data-specialization")
    };
    if (!unique(ids.cases) || !unique(ids.skills) || !unique(ids.achievements) || !unique(ids.specializations)) return null;
    return {
      role: role,
      summary: summary,
      cases: cases,
      skills: skills,
      achievements: achievements,
      specializations: specializations,
      notes: notes,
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

  function visibleSpecializations(selected) {
    var seen = new Set();
    var order = [];
    selected.forEach(function (profile) {
      profile.specializationOrder.forEach(function (id) {
        if (seen.has(id)) return;
        seen.add(id);
        order.push(id);
      });
    });
    return order;
  }

  function applyTargeting(dom, profile, orders, specializationIds) {
    var snapshot = {
      role: dom.role.textContent,
      summary: dom.summary.textContent,
      cases: dom.cases.slice(),
      skills: dom.skills.slice(),
      achievements: dom.achievements.slice(),
      specializations: dom.specializations.slice(),
      specializationHidden: dom.specializations.map(function (node) { return node.hidden; }),
      noteHidden: dom.notes.map(function (node) { return node.hidden; })
    };
    try {
      dom.role.textContent = profile.role;
      dom.summary.textContent = profile.summary;
      reorder(dom.caseParent, orders.cases);
      reorder(dom.skillParent, orders.skills);
      reorder(dom.achievementParent, orders.achievements);
      var selected = new Set(specializationIds);
      var specializationNodes = nodesInOrder(dom.specializations, specializationIds, "data-specialization");
      if (specializationNodes.indexOf(undefined) !== -1) throw new Error("specialization");
      specializationNodes.forEach(function (node) { node.hidden = false; });
      dom.specializations.forEach(function (node) {
        if (!selected.has(node.getAttribute("data-specialization"))) node.hidden = true;
      });
      reorder(dom.specializationParent, specializationNodes.concat(dom.specializations.filter(function (node) {
        return !selected.has(node.getAttribute("data-specialization"));
      })));
      dom.notes.forEach(function (node) {
        node.hidden = node.getAttribute("data-experience-note") !== profile.id;
      });
      return true;
    } catch (error) {
      dom.role.textContent = snapshot.role;
      dom.summary.textContent = snapshot.summary;
      reorder(dom.caseParent, snapshot.cases);
      reorder(dom.skillParent, snapshot.skills);
      reorder(dom.achievementParent, snapshot.achievements);
      reorder(dom.specializationParent, snapshot.specializations);
      snapshot.specializations.forEach(function (node, index) { node.hidden = snapshot.specializationHidden[index]; });
      dom.notes.forEach(function (node, index) { node.hidden = snapshot.noteHidden[index]; });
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
    var skillOrder = prioritize(dom.ids.skills, selected.map(function (profile) { return profile.skillOrder; }), coefficients);
    var achievementOrder = prioritize(dom.ids.achievements, selected.map(function (profile) { return profile.achievementOrder; }), coefficients);
    var caseNodes = nodesInOrder(dom.cases, caseOrder, "data-case");
    var skillNodes = nodesInOrder(dom.skills, skillOrder, "data-skill");
    var achievementNodes = nodesInOrder(dom.achievements, achievementOrder, "data-achievement");
    var specializationIds = visibleSpecializations(selected);
    if (caseNodes.indexOf(undefined) !== -1 || skillNodes.indexOf(undefined) !== -1 || achievementNodes.indexOf(undefined) !== -1) {
      return { applied: false, reason: "dom-mismatch" };
    }

    var applied = applyTargeting(dom, selected[0], {
      cases: caseNodes,
      skills: skillNodes,
      achievements: achievementNodes
    }, specializationIds);
    if (!applied) return { applied: false, reason: "apply" };
    return {
      applied: true,
      profiles: selected.map(function (profile) { return profile.id; }),
      caseOrder: caseOrder,
      skillOrder: skillOrder,
      achievementOrder: achievementOrder
    };
  }

  return {
    parseFocus: parseFocus,
    prioritize: prioritize,
    validateConfig: validateConfig,
    start: start
  };
});
