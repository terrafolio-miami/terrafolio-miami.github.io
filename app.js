// Terrafolio app: the Today screen, Check yourself, flashcards, and the Progress map.
// Reads data.json (built by build.py). Everything the reader does is kept on
// this device only, in localStorage; there are no accounts.
// The design and the research behind it are in docs/gamification.md.

(function () {
  "use strict";

  var KEY = "terrafolio";
  var LAST = 19;
  var MASTERED = 3;                                   // box 3 = right in three separate sessions
  var INTERVAL = { 1: 1, 2: 1, 3: 3, 4: 7, 5: 14 };   // days until a topic in this box is due again
  var MAX_REVIEWS = 5;
  var app = document.getElementById("app");
  var view = app.dataset.view || "today";

  // ---- storage and dates -------------------------------------------------

  function load() {
    var s;
    try { s = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { s = {}; }
    s.seen = s.seen || {};
    s.topics = s.topics || {};
    s.active = s.active || [];
    s.reviewed = s.reviewed || [];
    s.milestones = s.milestones || {};
    s.shown = s.shown || [];
    s.read = s.read || {};
    s.flash = s.flash || {};
    if (s.chapter && !s.done) s.done = range(1, s.chapter - 1);  // readers from before the map
    s.done = s.done || [];
    return s;
  }
  function save(s) {
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* private mode: this visit only */ }
  }
  function range(a, b) { var r = []; for (var i = a; i <= b; i++) r.push(i); return r; }
  function iso(d) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  function today() { return iso(new Date()); }
  function addDays(date, n) { var d = new Date(date + "T12:00:00"); d.setDate(d.getDate() + n); return iso(d); }
  function weekday(date) { var w = new Date(date + "T12:00:00").getDay(); return w > 0 && w < 6; }
  function prevWeekday(date) { do { date = addDays(date, -1); } while (!weekday(date)); return date; }
  function nextWeekday(date) { do { date = addDays(date, 1); } while (!weekday(date)); return date; }
  function remember(list, date) { if (list.indexOf(date) < 0) list.push(date); while (list.length > 400) list.shift(); }
  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; });
  }
  // Render a view. Focus moves to `focusSel` (default: the view's heading) so
  // screen-reader and keyboard users land on the new content, not on <body>.
  var keyHandler = null;
  document.addEventListener("keydown", function (e) {
    if (keyHandler && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) keyHandler(e);
  });
  function el(html, focusSel, title) {
    keyHandler = null;
    app.innerHTML = html;
    window.scrollTo(0, 0);
    var h1 = app.querySelector("h1");
    document.title = (title || (h1 ? h1.textContent : "Today")) + " · Terrafolio";
    var target = focusSel ? app.querySelector(focusSel) : h1;
    if (target) {
      if (!target.hasAttribute("tabindex") && !/BUTTON|A|INPUT/.test(target.tagName)) target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
    }
  }
  function on(id, fn) { var b = document.getElementById(id); if (b) b.addEventListener("click", fn); }
  function plural(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }

  // ---- the weekday run (streak) ------------------------------------------
  // Counts weekdays the reader opened Today. Weekends never count against it.
  // A single missed weekday is repaired by a Check session on the next weekday.
  // It is never shown as broken: after a gap it simply starts again.

  function run(s, assumeRepair) {
    var reviewed = assumeRepair ? s.reviewed.concat([today()]) : s.reviewed;
    var day = weekday(today()) ? today() : prevWeekday(today());
    var n = 0;
    for (var i = 0; i < 400; i++) {
      if (s.active.indexOf(day) >= 0) n++;
      else if (day !== today() && reviewed.indexOf(nextWeekday(day)) >= 0 && s.active.indexOf(prevWeekday(day)) >= 0) { /* repaired */ }
      else if (day !== today()) break;
      day = prevWeekday(day);
    }
    if (n > (s.best || 0)) s.best = n;
    return n;
  }
  function runLine(s) {
    if (repairHint(s)) return "This run: " + run(s, true) + " weekdays, if you Check today";
    var n = run(s);
    if (!n) return "";
    if (n === 1) {
      var back = s.active.some(function (d) { return d < today(); });
      var monday = new Date().getDay() === 1;
      return back ? (monday ? "New week · day 1" : "Fresh start · day 1") : "Day 1";
    }
    return "This run: " + n + " weekdays" + (s.best > n ? " · Best: " + s.best : "");
  }
  function repairHint(s) {
    var t = today();
    if (!weekday(t)) return "";
    var missed = prevWeekday(t);
    if (s.active.indexOf(missed) >= 0 || s.reviewed.indexOf(t) >= 0) return "";
    return s.active.indexOf(prevWeekday(missed)) >= 0 ? "Missed a day? One Check today keeps your run going." : "";
  }

  // ---- mastery -----------------------------------------------------------

  function mastered(s, id) { var t = s.topics[id]; return !!t && t.box >= MASTERED; }
  function due(s, data) {
    return Object.keys(s.topics).filter(function (id) {
      return data.topics[id] && s.topics[id].due <= today() && s.topics[id].last !== today();
    }).sort(function (a, b) { return s.topics[a].due < s.topics[b].due ? -1 : 1; }).slice(0, MAX_REVIEWS);
  }
  function grade(s, id, right) {
    var t = s.topics[id] || { box: 0 };
    if (t.last === today()) return t;               // one step per topic per day: sessions must be days apart
    t.box = right ? Math.min((t.box || 0) + 1, 5) : 1;
    t.n = (t.n || 0) + 1;
    t.last = today();
    t.due = addDays(today(), INTERVAL[t.box]);
    s.topics[id] = t;
    return t;
  }
  function chapterMastery(s, data, n) {
    var ids = data.chapters[n].topics || [];
    return { total: ids.length, mastered: ids.filter(function (id) { return mastered(s, id); }).length };
  }
  function readiness(s, data) {
    var total = 0, got = 0;
    s.done.forEach(function (n) { var m = chapterMastery(s, data, n); total += m.total; got += m.mastered; });
    return total ? { pct: Math.round(100 * got / total), got: got, total: total } : null;
  }

  // ---- milestones ----------------------------------------------------------

  // Badges: earned once, kept for good. Locked ones show what earns them.
  function masteredCount(s) { return Object.keys(s.topics).filter(function (id) { return mastered(s, id); }).length; }
  function readCount(s) { return Object.keys(s.read).length; }
  var BADGES = [
    { key: "first-topic", icon: "📖", name: "First topic", how: "Finish one day's cards.", test: function (s) { return readCount(s) >= 1; } },
    { key: "run-5", icon: "🔥", name: "Five-day run", how: "Study five weekdays in a row.", test: function (s) { return (s.best || 0) >= 5; } },
    { key: "first-mastered", icon: "⭐", name: "First mastered", how: "Answer a topic right on three separate days.", test: function (s) { return masteredCount(s) >= 1; } },
    { key: "first-chapter", icon: "✅", name: "Chapter done", how: "Finish a chapter in your course.", test: function (s) { return (s.doneCount || 0) >= 1; } },
    { key: "run-10", icon: "🔥", name: "Ten-day run", how: "Study ten weekdays in a row.", test: function (s) { return (s.best || 0) >= 10; } },
    { key: "mastered-10", icon: "🌟", name: "Ten mastered", how: "Master ten topics.", test: function (s) { return masteredCount(s) >= 10; } },
    { key: "chapter-mastered", icon: "🏅", name: "Chapter mastered", how: "Master every topic in one chapter.", test: function (s, data) {
      return Object.keys(data.chapters).some(function (n) { var c = chapterMastery(s, data, n); return c.total && c.mastered === c.total; }); } },
    { key: "halfway", icon: "⛰️", name: "Halfway", how: "Finish Chapter 10.", test: function (s) { return s.done.indexOf(10) >= 0; } },
    { key: "run-20", icon: "🔥", name: "Twenty-day run", how: "Study twenty weekdays in a row.", test: function (s) { return (s.best || 0) >= 20; } },
    { key: "mastered-50", icon: "💫", name: "Fifty mastered", how: "Master fifty topics.", test: function (s) { return masteredCount(s) >= 50; } },
    { key: "all-done", icon: "🎓", name: "All nineteen", how: "Finish every chapter. Then the exam.", test: function (s) { return s.done.length >= LAST; } }
  ];
  function award(s, data) {
    run(s);  // keeps s.best current
    BADGES.forEach(function (b) { if (!s.milestones[b.key] && b.test(s, data)) s.milestones[b.key] = today(); });
  }
  function newMilestones(s) {
    var fresh = BADGES.filter(function (b) { return s.milestones[b.key] && s.shown.indexOf(b.key) < 0; });
    Object.keys(s.milestones).forEach(function (k) { if (s.shown.indexOf(k) < 0) s.shown.push(k); });
    return fresh.map(function (b) {
      return '<div class="badge-pop" role="status"><span class="badge-icon" aria-hidden="true">' + b.icon + "</span>" +
        "<span><strong>Badge earned: " + esc(b.name) + "</strong><small>" + esc(b.how) + "</small></span></div>";
    }).join("");
  }

  // The always-visible scoreboard: weekday run, topics mastered, this chapter.
  function chapterOf(id) { return +String(id).split("-")[0].slice(2); }
  function chapterRead(s, data, n) {
    var items = data.chapters[n].items;
    return { read: items.filter(function (i) { return s.read[i.topic] || s.topics[i.topic]; }).length, total: items.length };
  }
  function statsBar(s, data) {
    var n = Math.min(s.chapter, LAST), r = run(s), m = masteredCount(s), c = chapterRead(s, data, n);
    var pct = c.total ? Math.round(100 * c.read / c.total) : 0;
    return '<a class="stats-bar" href="progress.html" aria-label="Weekday run ' + r + ", " + m + " topics mastered, Chapter " + n + ": " + c.read + " of " + c.total + ' topics read. Open progress.">' +
      '<span class="stat"><span aria-hidden="true">🔥</span> ' + r + "</span>" +
      '<span class="stat"><span aria-hidden="true">⭐</span> ' + m + "</span>" +
      '<span class="stat grow">Ch ' + n + ' <span class="mini-bar" aria-hidden="true"><span style="width:' + pct + '%"></span></span> ' + c.read + "/" + c.total + "</span></a>";
  }

  // ---- setup: chapter, then plan -------------------------------------------

  function picker(data, s) {
    var rows = Object.keys(data.chapters).map(function (n) {
      return '<li><button class="row" data-ch="' + n + '"' + (+n === s.chapter ? ' aria-current="true"' : "") + ">" +
        "Chapter " + n + "<small>" + esc(data.chapters[n].name) + "</small></button></li>";
    }).join("");
    el('<h1>Which chapter are you on?</h1><p class="tagline">The one you will open next in your course. Everything before it counts as done.</p>' +
      '<ul class="toc chapters">' + rows + "</ul>");
    app.querySelectorAll("button[data-ch]").forEach(function (b) {
      b.addEventListener("click", function () {
        s.chapter = +b.dataset.ch;
        s.done = range(1, s.chapter - 1);
        s.day = null;
        save(s);
        if (!s.planAsked) planner(data, s); else start(data);
      });
    });
  }

  function planner(data, s) {
    var ideas = ["Weekdays, with morning coffee", "Weekdays, on my lunch break", "Weekdays, before bed"];
    el('<h1>When will you read?</h1><p class="tagline">A time and a place you already have. People who name one follow through far more often.</p>' +
      ideas.map(function (i) { return '<button class="row" data-plan="' + esc(i) + '">' + esc(i) + "</button>"; }).join("") +
      '<p><label class="field-label" for="plan">Or write your own</label><input id="plan" class="field" autocomplete="off" value="' + esc(s.plan || "") + '"></p>' +
      '<button class="done" id="save-plan">Save</button><p class="quiet"><button class="link" id="skip">Skip</button></p>');
    function finish(plan) { s.plan = plan; s.planAsked = true; save(s); start(data); }
    app.querySelectorAll("button[data-plan]").forEach(function (b) {
      b.addEventListener("click", function () { finish(b.dataset.plan); });
    });
    on("save-plan", function () { finish(document.getElementById("plan").value.trim()); });
    on("skip", function () { finish(s.plan || ""); });
  }

  // ---- Today -----------------------------------------------------------------

  function pick(s, chapter) {
    var items = chapter.items;
    if (!items.length) return null;
    var day = s.day;
    if (day && day.date === today() && day.chapter === s.chapter) {
      var kept = items.filter(function (i) { return i.id === day.id; })[0];
      if (kept) return kept;
    }
    var seen = s.seen[s.chapter] || [];
    var next = items.filter(function (i) { return seen.indexOf(i.id) < 0; })[0];
    if (!next) { seen = []; next = items[0]; }  // read them all: start the chapter's set over
    seen.push(next.id);
    s.seen[s.chapter] = seen;
    s.day = { date: today(), chapter: s.chapter, id: next.id };
    return next;
  }

  function todayView(data) {
    var s = load();
    if (!s.chapter) return picker(data, s);
    if (s.chapter > LAST) return finished(data, s);
    remember(s.active, today());
    var chapter = data.chapters[s.chapter];
    var item = pick(s, chapter);
    award(s, data);
    var banner = newMilestones(s);
    var streak = runLine(s);
    save(s);

    if (item && item.type === "deck") return deckView(data, s, item, banner, "today");

    var date = new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
    var body;
    if (!item) {
      body = "<p>There is nothing for Chapter " + s.chapter + " in the library yet. Read the chapter in your course.</p>";
    } else if (item.type === "note") {
      body = item.html;
    } else {
      body = '<article class="note"><p class="meta">From the Chapter ' + s.chapter + " companion</p>" +
        "<h2>" + esc(item.title) + "</h2>" + item.html +
        '<p class="pointer"><a href="' + item.href + '">This section in the companion</a></p></article>';
    }

    el(banner +
      '<p class="kicker">Today · ' + esc(date) + (streak ? " · " + esc(streak) : "") + "</p>" +
      "<h1>Chapter " + s.chapter + "</h1>" +
      '<p class="tagline">' + esc(chapter.name) + "</p>" +
      (s.plan ? '<p class="plan">Your plan: ' + esc(s.plan) + "</p>" : "") +
      body +
      checkLine(s, data, item) +
      (chapter.companion ? '<a class="next" href="' + chapter.companion + '"><small>Before you open the chapter</small>Read the Chapter ' + s.chapter + " companion →</a>" : "") +
      '<button class="done" id="done">Done with this chapter</button>' +
      '<p class="quiet"><button class="link" id="change">Change chapter</button></p>');

    on("check", function () { check(data, checkTopic(s, data, item)); });
    on("done", function () { doneWithChapter(data, s); });
    on("change", function () { picker(data, s); });
  }

  // After an answer: mark the right option and the reader's pick in words as
  // well as colour, disable the set, and return the verdict HTML.
  function markAnswer(chosen, q) {
    var right = +chosen.dataset.k === q.answer;
    app.querySelectorAll("button.option").forEach(function (o) {
      o.disabled = true;
      if (+o.dataset.k === q.answer) {
        o.classList.add("right");
        o.insertAdjacentHTML("beforeend", '<span class="mark">✓ Right answer</span>');
      } else if (o === chosen) {
        o.classList.add("wrong");
        o.insertAdjacentHTML("beforeend", '<span class="mark">✗ Your answer</span>');
      }
    });
    return right;
  }
  function verdictHTML(right, q) {
    return '<p class="verdict" id="verdict" tabindex="-1">' + (right ? "Right." : "Not quite.") + "</p><p>" + esc(q.why) + "</p>";
  }

  // ---- Today as cards ----------------------------------------------------------
  // One topic a day as four short cards and one question, like stories: tap the
  // right side (or swipe left) for the next card, the left side to go back.

  var LABELS = { idea: "The idea", scene: "Picture it", trap: "The trap", remember: "Remember" };

  // mode "today": the day's topic (kept all day, ends on Done for today).
  // mode "study": any topic opened from a chapter page (ends on Next topic).
  function deckView(data, s, item, banner, mode) {
    mode = mode || "today";
    var keys = ["idea", "scene", "trap", "remember"];
    var steps = keys.length + (item.question ? 1 : 0);
    var ch = chapterOf(item.topic);
    var items = data.chapters[ch].items;
    var pos = items.indexOf(item);
    var where = "Chapter " + ch + " · Topic " + (pos + 1) + " of " + items.length;
    var i = 0;

    function chrome(inner) {
      var bars = "";
      for (var k = 0; k < steps; k++) bars += '<span class="seg' + (k <= i ? " on" : "") + '"></span>';
      return banner + (mode === "today" ? statsBar(load(), data) : '<a class="back-link" href="chapter.html#' + ch + '">← Chapter ' + ch + "</a>") +
        '<p class="kicker">' + (mode === "today" ? "Today · " : "") + where + "</p>" +
        '<h1 class="deck-title">' + esc(item.title) + "</h1>" +
        '<div class="segments" aria-hidden="true">' + bars + "</div>" + inner;
    }

    function show() {
      if (i < keys.length) {
        var label = LABELS[keys[i]];
        el(chrome('<div class="card" id="card" role="group" aria-roledescription="card" aria-label="Card ' + (i + 1) + " of " + steps + ": " + label + '">' +
          '<p class="card-label">' + label + "</p>" +
          '<p class="card-text">' + esc(item.cards[keys[i]]) + "</p>" +
          '<p class="card-hint" aria-hidden="true">' + (i === 0 ? "Tap or swipe for the next card" : "") + "</p></div>" +
          '<div class="card-nav"><button class="nav-btn" id="prev"' + (i === 0 ? " disabled" : "") + '>← Back</button>' +
          '<span class="count" aria-hidden="true">' + (i + 1) + " / " + steps + "</span>" +
          '<button class="nav-btn primary" id="next">' + (i + 1 < steps ? "Next →" : "Finish") + "</button></div>"),
          i === 0 ? "h1" : "#card", "Card " + (i + 1) + " of " + steps);
        on("prev", function (e) { e.stopPropagation(); go(-1); });
        on("next", function (e) { e.stopPropagation(); go(1); });
        keyHandler = function (e) {
          if (e.key === "ArrowRight") { e.preventDefault(); go(1); }
          else if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); }
        };
        var card = document.getElementById("card");
        card.addEventListener("click", function (e) {
          var r = card.getBoundingClientRect();
          go(e.clientX - r.left < r.width / 3 ? -1 : 1);
        });
        var x0 = null;
        card.addEventListener("touchstart", function (e) { x0 = e.touches[0].clientX; }, { passive: true });
        card.addEventListener("touchend", function (e) {
          if (x0 === null) return;
          var dx = e.changedTouches[0].clientX - x0;
          x0 = null;
          if (Math.abs(dx) > 40) { e.preventDefault(); go(dx < 0 ? 1 : -1); }
        });
      } else {
        ask();
      }
    }
    function go(d) {
      i = Math.max(0, i + d);
      if (i >= steps) return end();
      show();
    }

    function ask() {
      var q = item.question;
      el(chrome('<div class="card quiz" role="group" aria-labelledby="qlabel q"><p class="card-label" id="qlabel">Quick check</p>' +
        '<p class="card-q" id="q">' + esc(q.q) + '</p><div class="options">' +
        q.options.map(function (o, k) { return '<button class="option" data-k="' + k + '">' + esc(o) + "</button>"; }).join("") +
        '</div><div id="feedback"></div></div>' +
        '<div class="card-nav"><button class="nav-btn" id="prev">← Back</button></div>'), ".card.quiz", "Quick check");
      on("prev", function () { go(-1); });
      keyHandler = function (e) { if (e.key === "ArrowLeft") { e.preventDefault(); go(-1); } };
      app.querySelectorAll("button.option").forEach(function (b) {
        b.addEventListener("click", function () {
          var right = markAnswer(b, q);
          var back = document.getElementById("prev");
          if (back) back.remove();
          keyHandler = null;
          var s2 = load();
          if (data.topics[item.topic]) grade(s2, item.topic, right);
          remember(s2.reviewed, today());
          save(s2);
          document.getElementById("feedback").innerHTML = verdictHTML(right, q) +
            '<button class="done" id="finish">' + (mode === "today" ? "Done for today" : "Finish topic") + "</button>";
          document.getElementById("verdict").focus();
          on("finish", end);
        });
      });
    }

    // Shared top of both end screens: the topic counted, the chapter bar
    // filling, the run, and any badge just earned.
    function celebrate(s2) {
      var before = chapterRead(s2, data, ch).read;
      var fresh = !s2.read[item.topic];
      s2.read[item.topic] = s2.read[item.topic] || today();
      remember(s2.active, today());
      award(s2, data);
      var c = chapterRead(s2, data, ch);
      var from = Math.round(100 * (fresh ? before : c.read) / c.total), to = Math.round(100 * c.read / c.total);
      var r = run(s2);
      return newMilestones(s2) +
        '<div class="celebrate">' +
        '<p class="celebrate-big"><span aria-hidden="true">✓</span> Topic ' + (pos + 1) + " of " + c.total + " done</p>" +
        '<div class="bar big" role="img" aria-label="Chapter ' + ch + ": " + c.read + " of " + c.total + ' topics read"><span data-to="' + to + '" style="width:' + from + '%"></span></div>' +
        '<p class="celebrate-sub">Chapter ' + ch + ": " + c.read + " of " + c.total + " read · " +
        '<span aria-hidden="true">🔥</span> ' + plural(r, "weekday") + " in a row</p></div>";
    }
    function fill() {
      var bar = app.querySelector(".celebrate .bar span");
      if (bar) requestAnimationFrame(function () { requestAnimationFrame(function () { bar.style.width = bar.dataset.to + "%"; }); });
    }

    function end() {
      var s2 = load();
      var top = celebrate(s2);
      if (mode === "study") {
        save(s2);
        var next = items[pos + 1];
        el(top + "<h1>" + esc(item.title) + "</h1>" +
          '<p class="remember">' + esc(item.cards.remember) + "</p>" +
          (next ? '<a class="next" href="chapter.html#' + ch + "/" + next.topic + '"><small>Next topic</small>' + esc(next.title) + " →</a>" : "") +
          '<p class="quiet"><a class="link" href="chapter.html#' + ch + '">Back to Chapter ' + ch + "</a></p>", "h1");
        fill();
        return;
      }
      if (s2.day) s2.day.finished = true;
      save(s2);
      s = s2;
      var chapter = data.chapters[s.chapter];
      el(statsBar(s, data) + top + "<h1>Done for today.</h1>" +
        '<p class="remember">' + esc(item.cards.remember) + "</p>" +
        '<p class="quiet-left"><button class="link" id="again">See the cards again</button> <a class="link" href="chapter.html#' + ch + '">All Chapter ' + ch + " topics</a></p>" +
        '<button class="check" id="more">One more topic<small>Optional. Tomorrow carries on from there.</small></button>' +
        (pushSupport() !== "off" && !s.reminders && !s.remindersOffered ? '<a class="check" href="progress.html#reminders" id="offer">Want a nudge at ' + HOURS_TEXT + "?<small>Study reminders, on Progress. Turn off any time.</small></a>" : "") +
        checkLine(s, data, item) +
        (catchUpBox(s, data) || flashLinks(s, data)) +
        (exam(s) ? '<p class="plan">' + examLine(s) + "</p>"
          : !s.exam && !s.examOffered ? '<a class="check" href="progress.html#exam" id="exam-offer">Know your exam date?<small>Add it on Progress, and your cards come back in time for it.</small></a>' : "") +
        (s.plan ? '<p class="plan">Your plan: ' + esc(s.plan) + "</p>" : "") +
        '<button class="done secondary" id="done">Done with Chapter ' + s.chapter + " in my course</button>" +
        '<p class="quiet"><button class="link" id="change">Change chapter</button> <a class="link" href="' + chapter.companion + '">Chapter ' + s.chapter + " as text</a></p>", "h1");
      fill();
      on("again", function () { i = 0; show(); });
      on("more", function () { var s3 = load(); s3.day = null; save(s3); todayView(data); });
      if (document.getElementById("offer")) { var s4 = load(); s4.remindersOffered = true; save(s4); }
      if (document.getElementById("exam-offer")) { var s5 = load(); s5.examOffered = true; save(s5); }
      wireCatchUp(data);
      on("check", function () { check(data, checkTopic(s, data, item)); });
      on("done", function () { doneWithChapter(data, s); });
      on("change", function () { picker(data, s); });
    }

    if (mode === "today" && s.day && s.day.finished) {
      // Already done today: show the end screen without counting it twice.
      end();
    } else {
      show();
    }
  }

  function doneWithChapter(data, s) {
    var to = s.chapter + 1;
    var msg = to > LAST ? "Done with Chapter " + s.chapter + ", the last one?"
      : "Done with Chapter " + s.chapter + "? Today moves on to Chapter " + to + ".";
    if (!window.confirm(msg)) return;
    if (s.done.indexOf(s.chapter) < 0) s.done.push(s.chapter);
    s.doneCount = (s.doneCount || 0) + 1;
    s.chapter = to;
    s.day = null;
    save(s);
    todayView(data);
  }

  // The topic to check today: the day's own topic if it has questions, otherwise
  // the chapter's first quizzed topic not yet started (a note may sit outside them).
  function checkTopic(s, data, item) {
    if (item && item.topic && data.topics[item.topic]) return item.topic;
    var ids = data.chapters[s.chapter].topics || [];
    return ids.filter(function (id) { return !s.topics[id]; })[0] || null;
  }

  function checkLine(s, data, item) {
    var topic = checkTopic(s, data, item);
    var reviews = due(s, data).filter(function (id) { return id !== topic; }).length;
    var checked = topic && s.topics[topic] && s.topics[topic].last === today();
    var hint = repairHint(s);
    if (checked) {
      var t = s.topics[topic];
      return '<p class="check-done">Checked today. This topic comes back in ' + plural(INTERVAL[t.box], "day") +
        (mastered(s, topic) ? " (mastered)." : ".") + "</p>" +
        (reviews ? '<button class="check" id="check">' + plural(reviews, "topic") + " to review</button>" : "");
    }
    if (!topic && !reviews) return hint ? '<p class="check-done">' + esc(hint) + "</p>" : "";
    var label = topic ? "Check yourself · " + plural(data.topics[topic].questions.length, "question") : "";
    if (reviews) label += (label ? " · " : "") + plural(reviews, "topic") + " to review";
    return '<button class="check" id="check">' + label + "<small>Optional. Answers explain themselves.</small></button>" +
      (hint ? '<p class="check-done">' + esc(hint) + "</p>" : "");
  }

  function finished(data, s) {
    el("<h1>That was the last chapter.</h1><p>All nineteen are done. What is left is the state exam; the companions and your reviews stay here.</p>" +
      '<p><a class="next" href="progress.html">See your progress</a></p>' +
      '<p class="quiet"><button class="link" id="change">Change chapter</button></p>');
    on("change", function () { picker(data, s); });
  }

  // ---- Check yourself --------------------------------------------------------
  // Due reviews (one question each), then all of today's topic. Optional, no
  // timer, no score screen; every answer shows why.

  function check(data, topic) {
    var s = load();
    var queue = [];
    due(s, data).filter(function (id) { return id !== topic; }).forEach(function (id) {
      var qs = data.topics[id].questions;
      var t = s.topics[id];
      queue.push({ topic: id, q: qs[(t.n || 0) % qs.length], review: true });  // a different question each review
    });
    if (topic && data.topics[topic] && !(s.topics[topic] && s.topics[topic].last === today())) {
      data.topics[topic].questions.forEach(function (q) { queue.push({ topic: topic, q: q }); });
    }
    var results = {};
    var i = 0;

    function ask() {
      if (i >= queue.length) return finish();
      var item = queue[i], q = item.q, info = data.topics[item.topic];
      el('<p class="kicker">' + (item.review ? "Review" : "Check yourself") + " · " + (i + 1) + " of " + queue.length + "</p>" +
        '<p class="meta">Chapter ' + info.chapter + " · " + esc(info.title) + "</p>" +
        '<h1 class="question">' + esc(q.q) + "</h1>" +
        '<div class="options">' + q.options.map(function (o, k) {
          return '<button class="option" data-k="' + k + '">' + esc(o) + "</button>";
        }).join("") + "</div>" +
        '<div id="feedback"></div>' +
        '<p class="quiet"><button class="link" id="stop">Stop here</button></p>', null,
        (item.review ? "Review " : "Check yourself ") + (i + 1) + " of " + queue.length);
      app.querySelectorAll("button.option").forEach(function (b) {
        b.addEventListener("click", function () {
          var right = markAnswer(b, q);
          if (results[item.topic] === undefined) results[item.topic] = true;
          if (!right) results[item.topic] = false;
          document.getElementById("feedback").innerHTML = verdictHTML(right, q) +
            '<button class="done" id="next">' + (i + 1 < queue.length ? "Next" : "Finish") + "</button>";
          document.getElementById("verdict").focus();
          on("next", function () { i++; ask(); });
        });
      });
      on("stop", finish);
    }

    function finish() {
      var s2 = load();
      var lines = Object.keys(results).map(function (id) {
        var t = grade(s2, id, results[id]);
        var title = esc(data.topics[id].title);
        if (!results[id]) return "<li>" + title + ": back tomorrow, so it sticks.</li>";
        return "<li>" + title + ": " + (t.box >= MASTERED ? "mastered, " : "") + "next review in " + plural(INTERVAL[t.box], "day") + ".</li>";
      });
      if (lines.length) remember(s2.reviewed, today());
      award(s2, data);
      var banner = newMilestones(s2);
      save(s2);
      el(banner + "<h1>" + (lines.length ? "Checked." : "Stopped.") + "</h1>" +
        (lines.length ? '<ul class="results">' + lines.join("") + "</ul>" : "<p>Nothing was recorded. Come back to it any time.</p>") +
        '<p><a class="next" href="./">Back to today</a></p>' +
        '<p class="quiet"><a class="link" href="progress.html">Progress</a></p>');
    }

    if (!queue.length) {
      el("<h1>Nothing to check right now.</h1><p>Today's topic is done and no reviews are due.</p>" +
        '<p><a class="next" href="./">Back to today</a></p>');
      return;
    }
    ask();
  }

  // ---- Flashcards --------------------------------------------------------------
  // Recall first, then rate yourself, and the rating sets when the card returns
  // (Anki's idea, in a simpler form). s.flash[id] = { i: days between reviews,
  // e: how fast that gap grows, due, last }. Ratings are the reader's own
  // judgement, so they never count towards topic mastery, which needs right answers.

  var ROUND = 12;         // cards in one round, so a round stays short
  var MAX_GAP = 180;      // days
  var RATINGS = ["Again", "Hard", "Good", "Easy"];

  function flashDue(s, cards) {
    return cards.filter(function (c) { return s.flash[c.id] && dueDate(s, c.id) <= today(); });
  }
  function flashNew(s, cards) { return cards.filter(function (c) { return !s.flash[c.id]; }); }

  // ---- Exam date
  // With a date set, every card gets one look in the last two weeks before it.
  // Cards that would come back after the exam are spread over those days, so
  // they don't all land on the last one. Nothing stored changes: clear the date
  // and every card is back on its own schedule.

  var FINAL = 14;         // days

  function exam(s) { return s.exam && s.exam.date > today() ? s.exam : null; }
  function dueDate(s, id, f) {
    f = f || s.flash[id];
    var x = exam(s);
    if (!x) return f.due;
    var from = addDays(x.date, -FINAL);
    if (x.set > from) from = x.set;                   // set late: start from the day it was set
    if (f.due < x.date || f.last >= from) return f.due;
    var h = 0;
    for (var i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) % 9973;
    return addDays(from, h % daysBetween(from, x.date));
  }

  // ---- Catch-up
  // After missed days the pile can look hopeless. This offers one round of the
  // cards most likely to be slipping, and moves the rest to the coming days.

  var SPREAD = 14;        // longest catch-up, in days

  function allCards(data) {
    return Object.keys(data.chapters).reduce(function (a, n) { return a.concat(data.chapters[n].flashcards || []); }, []);
  }
  function overdue(s, data) {
    return allCards(data).filter(function (c) { return s.flash[c.id] && dueDate(s, c.id) < today(); });
  }
  // How to split the pile: this round, how many days for the rest, how many a day.
  function catchUpPlan(s, data) {
    var late = overdue(s, data);
    if (late.length <= ROUND) return null;
    var slip = function (c) { return daysBetween(dueDate(s, c.id), today()) / Math.max(1, s.flash[c.id].i); };
    late.sort(function (a, b) { return slip(b) - slip(a); });
    var x = exam(s), rest = late.slice(ROUND);
    var most = Math.min(SPREAD, x ? Math.max(1, daysUntil(x.date) - 1) : SPREAD);
    var days = Math.min(most, Math.ceil(rest.length / ROUND));
    return { total: late.length, now: late.slice(0, ROUND), rest: rest, days: days };
  }
  function catchUpBox(s, data) {
    var p = catchUpPlan(s, data);
    if (!p) return "";
    return '<div class="catch-up"><p><strong>Cards waiting from before? That\'s fine.</strong> Do ' + ROUND + " today. The other " + p.rest.length +
      " come back over the next " + plural(p.days, "day") + ", about " + Math.ceil(p.rest.length / p.days) + ' a day.</p><button class="done" id="catch-up">Start with ' + ROUND + " cards</button></div>";
  }
  function wireCatchUp(data) {
    on("catch-up", function () {
      var s = load(), p = catchUpPlan(s, data);
      if (!p) return start(data);
      p.rest.forEach(function (c, k) { s.flash[c.id].due = addDays(today(), 1 + k % p.days); });
      save(s);
      flashRound(data, null, p.now);
    });
  }

  // What rating r (0-3) would do to a card. A gap of 0 means "again this round".
  // `due` is when the card was due, which an exam date can bring forward.
  function schedule(f, r, due) {
    var next = { i: 0, e: f ? f.e : 2.5, last: today(), due: today() };
    if (r === 0) {
      if (f && f.i) next.e = Math.max(1.3, f.e - 0.2);
      return next;
    }
    if (f && f.i && (due || f.due) > today()) return f;      // practising early never moves the date
    if (!f) next.i = [0, 1, 3, 7][r];               // first time seen
    else if (!f.i) next.i = [0, 1, 1, 3][r];        // missed: start again from short gaps
    else {
      var hard = Math.max(f.i + 1, Math.round(f.i * 1.2));
      var good = Math.max(hard + 1, Math.round(f.i * f.e));
      next.i = [0, hard, good, Math.max(good + 1, Math.round(f.i * f.e * 1.3))][r];
      next.e = Math.min(3, Math.max(1.3, f.e + [0, -0.15, 0, 0.15][r]));
    }
    next.i = Math.min(next.i, MAX_GAP);
    next.due = addDays(today(), next.i);
    return next;
  }
  function daysBetween(a, b) { return Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / 864e5); }
  function daysUntil(date) { return daysBetween(today(), date); }
  function shuffle(list) {
    var a = list.slice();
    for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; }
    return a;
  }

  // A link for each chapter with cards due, and for the reader's own chapter.
  function flashLinks(s, data) {
    return Object.keys(data.chapters).map(function (n) {
      var cards = data.chapters[n].flashcards || [];
      var d = flashDue(s, cards).length;
      if (!cards.length || (!d && +n !== s.chapter)) return "";
      return '<a class="check" href="chapter.html#' + n + '/flashcards">Chapter ' + n + " flashcards<small>" + flashCount(s, cards) + "</small></a>";
    }).join("");
  }
  function flashCount(s, cards) {
    var d = flashDue(s, cards).length, fresh = flashNew(s, cards).length;
    return d || fresh ? [d ? d + " due" : "", fresh ? fresh + " new" : ""].filter(Boolean).join(" · ") : "Nothing due today";
  }

  function flashHome(data, n) {
    var cards = data.chapters[n].flashcards, s = load();
    var d = flashDue(s, cards), fresh = flashNew(s, cards);
    var ready = d.length + fresh.length;
    var next = cards.map(function (c) { return s.flash[c.id] ? dueDate(s, c.id) : ""; }).filter(function (x) { return x > today(); }).sort()[0];
    el('<a class="back-link" href="chapter.html#' + n + '">← Chapter ' + n + "</a>" +
      "<h1>Chapter " + n + " flashcards</h1>" +
      "<p>Answer from memory, turn the card, then say how well you knew it. That decides when you see it again.</p>" +
      catchUpBox(s, data) +
      '<div class="scoreboard">' +
      '<div><span class="big-num">' + d.length + "</span><small>due today</small></div>" +
      '<div><span class="big-num">' + fresh.length + "</span><small>new</small></div>" +
      '<div><span class="big-num">' + (cards.length - d.length - fresh.length) + "</span><small>coming back later</small></div></div>" +
      (ready ? '<button class="done" id="round">Study ' + plural(Math.min(ready, ROUND), "card") + "</button>"
        : '<p class="check-done">Nothing is due. The next card comes back in ' + plural(daysUntil(next), "day") + ".</p>") +
      '<button class="done secondary" id="cases">Only the real-life cases</button>' +
      '<button class="done secondary" id="all">Practice all ' + cards.length + ", in any order</button>" +
      '<p class="stats">Stop whenever you like. Practicing early never pushes a card\'s date back.</p>' +
      (exam(s) ? '<p class="stats">' + examLine(s) + " Every card you have started comes back at least once in the two weeks before it.</p>" : ""), "h1");
    wireCatchUp(data);
    on("round", function () { flashRound(data, n, shuffle(d).concat(fresh).slice(0, ROUND)); });
    on("cases", function () { flashRound(data, n, shuffle(cards.filter(function (c) { return c.kind === "cases"; }))); });
    on("all", function () { flashRound(data, n, shuffle(cards)); });
  }

  // n is the chapter, or null for a catch-up round, which mixes chapters.
  function flashRound(data, n, queue) {
    var total = queue.length, seen = {}, missed = {};

    function show() {
      if (!queue.length) return finish();
      var c = queue[0], isCase = c.kind === "cases";
      var pos = missed[c.id] ? "Once more" : (Object.keys(seen).length + 1) + " of " + total;
      el('<p class="kicker">Chapter ' + (n || chapterOf(c.id)) + " · " + pos + "</p>" +
        // The topic's title often gives the answer away, so it waits for the flip.
        '<h1 class="deck-title">' + (isCase ? "What would you do?" : "Recall") + "</h1>" +
        '<div class="card flash" id="card" role="group" aria-label="Flashcard">' +
        (isCase ? '<p class="flash-setup">' + esc(c.setup) + "</p>" : "") +
        '<p class="card-q">' + esc(isCase ? c.ask : c.front) + "</p>" +
        (isCase ? '<div class="flash-wrap"><label class="field-label" for="mine">Your answer, typed or said out loud (not saved)</label><textarea class="field" id="mine"></textarea></div>' : "") +
        '<div id="answer"></div></div>' +
        '<div id="controls"><button class="done" id="flip">Show answer</button></div>' +
        '<p class="quiet"><button class="link" id="stop">Stop here</button></p>', "#card", "Flashcard " + pos);
      on("flip", flip);
      on("stop", finish);
      if (!isCase) document.getElementById("card").addEventListener("click", flip);
      keyHandler = function (e) {
        if ((e.key === " " || e.key === "Enter") && !/BUTTON|A/.test(e.target.tagName)) { e.preventDefault(); flip(); }
      };
    }

    function flip() {
      var c = queue[0], box = document.getElementById("answer");
      if (box.innerHTML) return;
      var s = load(), f = s.flash[c.id];
      box.innerHTML = '<div class="flash-answer" id="shown" tabindex="-1">' + (c.kind === "cases"
        ? '<p class="card-label">What to do</p><p>' + esc(c.do) + '</p><p class="card-label">Why</p><p>' + esc(c.why) + "</p>"
        : '<p class="card-text">' + esc(c.back) + "</p>") + '<p class="stats">' + esc(c.topic) + "</p></div>";
      document.getElementById("controls").innerHTML = '<div class="rates" role="group" aria-label="How well did you know it?">' +
        RATINGS.map(function (name, r) {
          var to = schedule(f, r, f && dueDate(s, c.id));
          return '<button class="rate' + (r === 2 ? " good" : "") + '" data-r="' + r + '">' + name +
            "<small>" + (to.i ? plural(daysUntil(dueDate(s, c.id, to)), "day") : "this round") + "</small></button>";
        }).join("") + "</div>";
      app.querySelectorAll("button.rate").forEach(function (b) { b.addEventListener("click", function () { rate(+b.dataset.r); }); });
      keyHandler = function (e) { if (/^[1-4]$/.test(e.key)) { e.preventDefault(); rate(+e.key - 1); } };
      document.getElementById("shown").focus({ preventScroll: true });
      document.getElementById("controls").scrollIntoView({ block: "nearest" });
    }

    function rate(r) {
      var c = queue.shift(), s = load();
      s.flash[c.id] = schedule(s.flash[c.id], r, s.flash[c.id] && dueDate(s, c.id));
      remember(s.active, today());
      remember(s.reviewed, today());
      save(s);
      seen[c.id] = true;
      if (r === 0) { missed[c.id] = true; queue.splice(Math.min(4, queue.length), 0, c); }  // back after a few others
      show();
    }

    function finish() {
      var s = load(), cards = n ? data.chapters[n].flashcards : [];
      award(s, data);
      var banner = newMilestones(s);
      save(s);
      var count = Object.keys(seen).length, again = Object.keys(missed).length;
      var left = flashDue(s, cards).length + flashNew(s, cards).length;
      el(banner + "<h1>" + (count ? plural(count, "card") + " done." : "Stopped.") + "</h1>" +
        (count ? "<p>" + (again ? plural(again, "card") + " needed another look. " + (again === 1 ? "It comes" : "They come") + " back soonest." : "You knew every one.") + "</p>" : "") +
        (!n ? '<p>The rest of the pile comes back over the next days.</p><p class="quiet"><a class="link" href="./">Today</a> <a class="link" href="progress.html">Progress</a></p>'
          : (left ? '<button class="done" id="more">Another ' + plural(Math.min(left, ROUND), "card") + "</button>" : "<p>Nothing else is due today.</p>") +
          '<p class="quiet"><button class="link" id="home">Flashcards</button> <a class="link" href="chapter.html#' + n + '">Chapter ' + n + "</a></p>"));
      on("more", function () {
        var s2 = load();
        flashRound(data, n, shuffle(flashDue(s2, cards)).concat(flashNew(s2, cards)).slice(0, ROUND));
      });
      on("home", function () { flashHome(data, n); });
    }

    show();
  }

  // ---- Progress (the course map) ---------------------------------------------

  function progressView(data) {
    var s = load();
    if (!s.chapter) {
      el('<h1>Your course</h1><p>Pick your chapter on the <a href="./">Today</a> screen and your map starts here.</p>');
      return;
    }
    award(s, data);
    var banner = newMilestones(s);
    save(s);

    var doneN = s.done.length, r = run(s), m = masteredCount(s);
    var rows = Object.keys(data.chapters).map(function (n) {
      n = +n;
      var state = s.done.indexOf(n) >= 0 ? "done" : n === s.chapter ? "current" : "todo";
      var c = chapterRead(s, data, n), cm = chapterMastery(s, data, n);
      var pct = c.total ? Math.round(100 * c.read / c.total) : 0;
      return '<li class="ch ' + state + '"><a href="chapter.html#' + n + '">' +
        '<span class="dot" aria-hidden="true">' + (state === "done" ? "✓" : n) + "</span>" +
        '<span class="ch-body">Chapter ' + n + (state === "current" ? ' <span class="pill">You are here</span>' : "") +
        "<small>" + esc(data.chapters[n].name) + "</small>" +
        '<span class="mini-bar wide" aria-hidden="true"><span style="width:' + pct + '%"></span></span>' +
        "<small>" + c.read + " of " + c.total + " read · " + cm.mastered + " mastered</small></span>" +
        '<span class="chev" aria-hidden="true">›</span></a></li>';
    }).join("");
    var ready = readiness(s, data);
    var badges = BADGES.map(function (b) {
      var got = s.milestones[b.key];
      return '<li class="badge' + (got ? " got" : "") + '"><span class="badge-icon" aria-hidden="true">' + (got ? b.icon : "🔒") + "</span>" +
        "<strong>" + esc(b.name) + "</strong><small>" + (got ? "Earned " + got : esc(b.how)) + "</small></li>";
    }).join("");
    var earnedN = BADGES.filter(function (b) { return s.milestones[b.key]; }).length;

    el(banner + "<h1>Your course</h1>" +
      '<div class="scoreboard">' +
      '<div><span class="big-num">' + r + '</span><small><span aria-hidden="true">🔥</span> weekday run' + (s.best > r ? " · best " + s.best : "") + "</small></div>" +
      '<div><span class="big-num">' + m + '</span><small><span aria-hidden="true">⭐</span> topics mastered</small></div>' +
      '<div><span class="big-num">' + doneN + '<span class="of">/19</span></span><small><span aria-hidden="true">✅</span> chapters done</small></div></div>' +
      (ready ? '<p class="stats">Exam readiness: ' + ready.pct + "% of topics in finished chapters mastered. A guide, not a prediction.</p>" : "") +
      catchUpBox(s, data) +
      "<h2>Chapters</h2>" +
      '<ol class="map">' + rows + "</ol>" +
      "<h2>Badges <small class=\"h-note\">" + earnedN + " of " + BADGES.length + "</small></h2>" +
      '<ul class="badges">' + badges + "</ul>" +
      examSection(s) +
      remindersSection() +
      "<h2>Your plan</h2><p>" + (s.plan ? esc(s.plan) : "No plan yet.") + ' <button class="link" id="plan">Change</button></p>' +
      '<button class="done secondary" id="share">Share progress</button><pre id="share-text" class="share" hidden></pre>' +
      '<p class="quiet">Your progress is stored on this phone only.</p>');

    wireReminders();
    wireExam(data);
    wireCatchUp(data);
    if (/^#(exam|reminders)$/.test(location.hash) && document.getElementById(location.hash.slice(1))) {
      document.getElementById(location.hash.slice(1)).scrollIntoView();
    }
    on("plan", function () { planner(data, s); });
    on("share", function () {
      var text = "Terrafolio: Chapter " + Math.min(s.chapter, LAST) + " · " + doneN + " of 19 chapters done · " +
        plural(m, "topic") + " mastered · " + plural(r, "weekday") + " in a row · opened on " + plural(s.active.length, "day") + " · " + earnedN + " badges · " + today();
      if (navigator.share) { navigator.share({ text: text }).catch(function () {}); return; }
      var box = document.getElementById("share-text");
      box.textContent = text;
      box.hidden = false;
      if (navigator.clipboard) navigator.clipboard.writeText(text).catch(function () {});
    });
  }

  // ---- The exam date, set on Progress ----------------------------------------

  function longDate(date) { return new Date(date + "T12:00:00").toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" }); }
  function examLine(s) {
    var x = exam(s), n = daysUntil(x.date);
    return n === 1 ? "Your exam is tomorrow." : n + " days to your exam.";
  }
  // Chapters left against the days before the final two weeks, as a plain pace.
  function paceLine(s) {
    var left = LAST - s.done.length, days = daysUntil(exam(s).date) - FINAL;
    if (!left) return "Every chapter is done, so the time left is for review.";
    if (days <= 0) return "The last two weeks are for review, so your cards come first.";
    var each = Math.floor(days / left);
    var pace = each >= 1 ? "about one every " + (each === 1 ? "day" : each + " days") : "about " + Math.ceil(left / days) + " a day";
    return plural(left, "chapter") + " left: " + pace + " leaves two weeks for review.";
  }
  function examSection(s) {
    var x = exam(s);
    return '<h2 id="exam">Your exam date</h2>' +
      (x ? "<p>" + esc(longDate(x.date)) + ". " + examLine(s) + "</p><p>" + paceLine(s) + "</p>"
        : s.exam ? "<p>" + esc(longDate(s.exam.date)) + (s.exam.date === today() ? " is today. Good luck." : " has passed. Add a new date if you have one.") + "</p>"
        : "<p>Add the date of your state exam, and every flashcard you have started comes back at least once in the two weeks before it.</p>") +
      '<p><label class="field-label" for="exam-date">' + (s.exam ? "Change the date" : "Date") + '</label>' +
      '<input id="exam-date" class="field" type="date" min="' + addDays(today(), 1) + '" value="' + (x ? x.date : "") + '"></p>' +
      '<p id="exam-error" class="check-done" role="status"></p>' +
      '<button class="done secondary" id="save-exam">Save date</button>' +
      (s.exam ? '<p class="quiet"><button class="link" id="clear-exam">Remove the date</button></p>' : "");
  }
  function wireExam(data) {
    function store(value) {
      var s = load();
      s.exam = value;
      save(s);
      progressView(data);
      var h = document.getElementById("exam");
      h.setAttribute("tabindex", "-1");
      h.scrollIntoView();
      h.focus({ preventScroll: true });
    }
    on("save-exam", function () {
      var date = document.getElementById("exam-date").value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date <= today()) {
        document.getElementById("exam-error").textContent = "Pick a date after today.";
        return;
      }
      store({ date: date, set: today() });
    });
    on("clear-exam", function () { store(null); });
  }

  // ---- A chapter: every topic with its status; tap one to study it --------

  function chapterView(data) {
    var parts = location.hash.replace("#", "").split("/");
    var n = +parts[0] || load().chapter || 1;
    if (!data.chapters[n]) n = 1;
    var chapter = data.chapters[n];
    var s = load();
    var flash = chapter.flashcards || [];
    if (parts[1] === "flashcards" && flash.length) return flashHome(data, n);
    if (parts[1]) {
      var item = chapter.items.filter(function (i) { return i.topic === parts[1]; })[0];
      if (item && item.type === "deck") return deckView(data, s, item, "", "study");
    }
    var c = chapterRead(s, data, n), cm = chapterMastery(s, data, n);
    var pct = c.total ? Math.round(100 * c.read / c.total) : 0;
    var firstUnread = chapter.items.filter(function (i) { return !s.read[i.topic] && !s.topics[i.topic]; })[0];
    var rows = chapter.items.map(function (i, k) {
      var t = s.topics[i.topic], status, cls;
      if (mastered(s, i.topic)) { status = "Mastered"; cls = "mastered"; }
      else if (t && t.due <= today()) { status = "Review due"; cls = "due"; }
      else if (s.read[i.topic] || t) { status = "Read"; cls = "read"; }
      else { status = "Not started"; cls = "new"; }
      var icon = { mastered: "⭐", due: "↻", read: "✓", "new": "" }[cls];
      return '<li class="topic ' + cls + '"><a href="chapter.html#' + n + "/" + i.topic + '">' +
        '<span class="t-icon" aria-hidden="true">' + (icon || k + 1) + "</span>" +
        '<span class="t-body">' + esc(i.title) + "<small>" + status + "</small></span>" +
        '<span class="chev" aria-hidden="true">›</span></a></li>';
    }).join("");
    el('<a class="back-link" href="progress.html">← All chapters</a>' +
      "<h1>Chapter " + n + "</h1>" +
      '<p class="tagline">' + esc(chapter.name) + "</p>" +
      '<div class="bar big" role="img" aria-label="' + c.read + " of " + c.total + ' topics read"><span style="width:' + pct + '%"></span></div>' +
      '<p class="stats">' + c.read + " of " + c.total + " topics read · " + cm.mastered + " mastered</p>" +
      (firstUnread ? '<a class="next" href="chapter.html#' + n + "/" + firstUnread.topic + '"><small>' + (c.read ? "Continue" : "Start") + "</small>" + esc(firstUnread.title) + " →</a>" : "") +
      (flash.length ? '<a class="check" href="chapter.html#' + n + '/flashcards">Flashcards<small>' + flashCount(s, flash) + "</small></a>" : "") +
      '<ol class="topics">' + rows + "</ol>" +
      (chapter.companion ? '<p class="quiet"><a class="link" href="' + chapter.companion + '">Read the whole chapter as text</a></p>' : ""),
      "h1", "Chapter " + n);
  }

  // ---- Study reminders (push) ----------------------------------------------
  // Filled in by build.py from push.json; empty until the push server exists.

  // Turned on from Progress (and offered once after the first finished day).
  // The push server lives in push/; data.push holds its address and public key.
  var PUSH = null;
  var HOURS_TEXT = "9am, 1pm, 5pm and 9pm";
  function pushSupport() {
    if (!PUSH) return "off";
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      var ios = /iPhone|iPad/.test(navigator.userAgent);
      var standalone = window.navigator.standalone || matchMedia("(display-mode: standalone)").matches;
      return ios && !standalone ? "install" : "unsupported";
    }
    return Notification.permission === "denied" ? "denied" : "ok";
  }
  function remindersSection() {
    var sup = pushSupport();
    if (sup === "off") return "";
    var s = load();
    var body;
    if (sup === "install") body = "<p>On iPhone, reminders work once Terrafolio is on your Home Screen: Share → Add to Home Screen, then open it from there.</p>";
    else if (sup === "unsupported") body = "<p>This browser can't show reminders. On iPhone, open Terrafolio from your Home Screen.</p>";
    else if (sup === "denied") body = "<p>Notifications are blocked for Terrafolio. Turn them on in Settings → Notifications → Terrafolio.</p>";
    else body = '<p id="rem-status">' + (s.reminders ? "On: " : "") + HOURS_TEXT + ", every day.</p>" +
      '<button class="done' + (s.reminders ? " secondary" : "") + '" id="rem-toggle">' + (s.reminders ? "Turn off reminders" : "Turn on reminders") + "</button>";
    return '<h2 id="reminders">Study reminders</h2>' + body;
  }
  function wireReminders() {
    on("rem-toggle", function () {
      var btn = document.getElementById("rem-toggle");
      btn.disabled = true;
      (load().reminders ? reminderOff() : reminderOn()).then(function (msg) {
        var p = document.getElementById("rem-status");
        p.textContent = msg;
        p.setAttribute("role", "status");
        var on = load().reminders;
        btn.textContent = on ? "Turn off reminders" : "Turn on reminders";
        btn.className = "done" + (on ? " secondary" : "");
        btn.disabled = false;
      });
    });
  }
  function keyBytes(b64) {
    var bin = atob(b64.replace(/-/g, "+").replace(/_/g, "/"));
    return Uint8Array.from(bin, function (c) { return c.charCodeAt(0); });
  }
  function reminderOn() {
    return Notification.requestPermission().then(function (perm) {
      if (perm !== "granted") return "Reminders stay off: notifications weren't allowed.";
      return navigator.serviceWorker.ready.then(function (reg) {
        return reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(PUSH.publicKey) });
      }).then(function (sub) {
        return fetch(PUSH.endpoint + "/subscribe", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ subscription: sub.toJSON(), tz: Intl.DateTimeFormat().resolvedOptions().timeZone, test: true })
        });
      }).then(function (r) {
        if (!r.ok) throw new Error(r.status);
        var s = load(); s.reminders = true; save(s);
        return "On: " + HOURS_TEXT + ", every day. A test reminder is on its way.";
      });
    }).catch(function () { return "Couldn't turn reminders on. Check your connection and try again."; });
  }
  function reminderOff() {
    return navigator.serviceWorker.ready.then(function (reg) { return reg.pushManager.getSubscription(); })
      .then(function (sub) {
        if (!sub) return;
        return fetch(PUSH.endpoint + "/unsubscribe", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint })
        }).catch(function () {}).then(function () { return sub.unsubscribe(); });
      })
      .then(function () { var s = load(); s.reminders = false; save(s); return "Off. " + HOURS_TEXT + " when you turn them back on."; })
      .catch(function () { return "Couldn't turn reminders off. Try again."; });
  }

  function start(data) {
    PUSH = data.push;
    if (view === "progress") progressView(data);
    else if (view === "chapter") {
      chapterView(data);
      window.addEventListener("hashchange", function () { chapterView(data); });
    }
    else todayView(data);
  }

  fetch("data.json")
    .then(function (r) { return r.json(); })
    .then(start)
    .catch(function () {
      el('<p>The app could not load. Open the <a href="library.html">library</a> instead.</p>');
    });
})();
