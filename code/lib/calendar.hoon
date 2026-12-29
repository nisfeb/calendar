::  calendar: events over the recurrence engine
::
::  An event is one of three shapes, not a rule with modifiers:
::
::    %timed   a recurrence in a zone; each tick lasts per `fin`
::             (a point, a duration, or a wall-clock end time).
::             meetings, calls.
::    %allday  a recurrence in date-space; each tick is N whole
::             days, timezone-independent. trips, conferences.
::    %date    a bare recurring calendar date [month day]. no clock,
::             no anchor, no bounds. birthdays, holidays.
::
::  %timed and %allday wrap a `recur` — a pure clock (idx -> moment)
::  living as a file in /lib/rules/. The recurrence is nested one
::  layer in and shared by both shapes: `weekly` is written once and
::  either shape wraps it. %date needs no clock at all.
::
::  recur args are a json object end to end: the client sends them,
::  the grub stores them, the kind file reads them, the codec emits
::  them back. Self-describing, no per-kind knowledge outside the
::  kind file itself.
::
::  The calendar grub is portable intent: config + events. The order
::  index (occurrence times -> refs) is derived state in a sibling
::  cache grub, reinflated on news, blow-away-able. Both span edges
::  are indexed so boundary-straddling occurrences are found; each
::  ref carries its full span so queries never re-evaluate.
::
/<  rules  /lib/rules.hoon
|%
+$  eid    @ta
::  display payload, opaque to the engine: a json object read by the
::  UI and tools, passed through verbatim like recur args. Convention:
::  'name' (required nonempty at write), 'note', 'color'; anything
::  else ('location', 'gcal_id', ...) rides along untouched.
::
+$  meta   (map @t json)
+$  span   span:rules
::  a clock placed in the world: a kind file + its args + the anchor
::  for idx 0. shared by %timed and %allday.
::
+$  recur  [kind=rail:tarball args=(map @t json) start=@da]
::  optional clipping of the index space
::
+$  bound  [dom=(unit @ud) except=(set @ud)]
::  how a timed tick ends. %dur is the common case: start + a
::  duration (a dot is %dur ~s0), works with any recurrence. %to
::  names an absolute wall-clock end — a single event with both
::  endpoints given, never recurring.
::
+$  fin
  $%  [%dur d=@dr]
      [%to end=@da]
  ==
::
+$  event
  $%  [%timed =recur zone=(unit @t) =fin =bound =meta]
      [%allday =recur days=@ud =bound =meta]
      [%date month=@ud day=@ud =meta]
      [%todo due=(unit @da) done=(unit @da) =meta]   ::  a task: VTODO
  ==
::
::  the phase 1 noun: one calendar, events by id. Kept so a stored one
::  still loads; +lift turns it into the current shape.
+$  calendar-1
  $:  title=@t
      zone=(unit @t)
      horizon=@dr
      events=(map eid event)
  ==
::  an event's identity and history around its unchanged shape. uid is the
::  iCalendar UID (the phase 1 id for carried events, <random>@<ship> for
::  new ones, verbatim from a client or Google). etag is a hash of what a
::  client would get back. seq is the calendar's change counter at the
::  last write. alarms and props are what CalDAV clients will send that
::  the event shape does not model; they round-trip untouched.
+$  uid    @t
+$  etag   @t
::  an alarm's trigger: before the start, at a moment, or (%off) any other
::  offset: after the start, or from the end (TRIGGER;RELATED=END)
+$  alarm
  $:  trigger=$%([%rel before=@dr] [%abs at=@da] [%off end=? late=? d=@dr])
      desc=@t
  ==
+$  props  (list [k=@t v=@t])
+$  entry  [=event =uid =etag seq=@ud alarms=(list alarm) =props]
+$  cal-props  [name=@t color=@t kind=$~(%local ?(%local %google %caldav %ship)) remote=(unit @t)]
+$  logent  [=uid kind=?(%put %del)]
::  a calendar: its entries, and an append-only log of every put and
::  delete by seq, so a sync client asking "what changed since N" hears
::  about deletions too.
+$  cal
  $:  props=cal-props
      entries=(map uid entry)
      log=((mop @ud logent) lth)
      seq=@ud
  ==
+$  calendar
  $:  %2
      title=@t
      zone=(unit @t)   ::  display zone for the UI
      horizon=@dr      ::  how far ahead the cache inflates
      cals=(map @ta cal)
  ==
::
+$  ref    [=eid idx=@ud =span]
+$  order  ((mop @da (set ref)) lth)
::  thru: the wall we aimed for. stops: per event, where a
::  fuel-capped walk actually ended short of thru — absent for
::  events that were fully walked. Another app reads this noun
::  with its own copy of the type (orrery's cal-cache): its shape
::  does not change. What it was built from lives beside it.
::
+$  cache  [thru=@da stops=(map eid @da) =order]
::  +cache-ver: what a cache is current for: each calendar's seq (a
::  write moves it), the horizon, the zone (the day a task sits on), and
::  how rules expand (+expansion), so new code builds afresh
++  cache-ver
  |=  c=calendar
  ^-  @uv
  (sham [expansion horizon.c zone.c (~(run by cals.c) |=(k=cal seq.k))])
::  +expansion: bumped when a rule's occurrences change for the same
::  data (v37: a day an RRULE names twice is one occurrence; v39: DAILY
::  with BYMONTH and BYMONTHDAY is yearly; v40: a walk is bounded by
::  work and a COUNT is no longer shortened, a rule over 500 slots is
::  not read)
++  expansion  %40
++  on-order  ((on @da (set ref)) lth)
::
++  on-log    ((on @ud logent) lth)
++  fresh-cal  `cal`[['Calendar' '#1e3a5f' %local ~] ~ ~ 0]
++  fresh-calendar
  ^-  calendar
  ::  a year ahead: the cache holds every occurrence out to the horizon,
  ::  and each change writes it; a view past the horizon builds further
  [%2 'Calendar' ~ ~d365 (~(put by *(map @ta cal)) %default fresh-cal)]
::  +ensure-default: a calendar store always holds its %default local
::  calendar (and a title and horizon if bunted), so a fresh or empty
::  node never appears to have no calendars until the first event is
::  added. Fast path returns c unchanged when already valid.
++  ensure-default
  |=  c=calendar
  ^-  calendar
  ?:  ?&  !=('' title.c)
          !=(~s0 horizon.c)
          (~(has by cals.c) %default)
      ==
    c
  %=  c
    title    ?:(=('' title.c) 'Calendar' title.c)
    horizon  ?:(=(~s0 horizon.c) ~d365 horizon.c)
    cals     ?:((~(has by cals.c) %default) cals.c (~(put by cals.c) %default fresh-cal))
  ==
::  +make-etag: what a client would get back, hashed. The uid and seq are
::  identity, not content, so they are left out.
++  make-etag
  |=  e=entry
  ^-  etag
  (scot %uw (sham [event.e alarms.e props.e]))
::  +lift: any stored calendar noun to the current shape. A phase 1
::  calendar becomes the %default calendar; its ids become uids; every
::  event is entered once so the log starts complete.
::
::  ponytail: a %2 noun is taken as it is, not clammed: only this
::  calendar's own typed code writes one, and the kernel asks the mark
::  (which comes here) several times a change, each clam a walk of the
::  whole store (180 ms at 1,400 events, eight times a change). A new
::  shape needs a new head tag and a branch here, as phase 1 has.
++  lift
  |=  n=*
  ^-  calendar
  ?:  ?=([%2 *] n)  (ensure-default !<(calendar [-:!>(*calendar) n]))
  =/  old=calendar-1  ;;(calendar-1 n)
  =/  c=cal
    %+  roll  ~(tap by events.old)
    |=  [[id=eid ev=event] acc=_fresh-cal]
    (put-entry acc [ev id '' 0 ~ ~])
  (ensure-default [%2 title.old zone.old horizon.old (~(put by *(map @ta cal)) %default c)])
::  +put-entry: write an entry; seq and etag move, the log records it.
::  An override child's parent is re-stamped with it (+restamp).
++  put-entry
  |=  [c=cal e=entry]
  ^-  cal
  (restamp (put-one c e) (parent-of e))
++  put-one
  |=  [c=cal e=entry]
  ^-  cal
  =.  etag.e  (make-etag e)
  ::  a write that changes nothing is not a change: no seq, no log row,
  ::  so no push to a remote and no refetch by a client
  =/  old=(unit entry)  (~(get by entries.c) uid.e)
  ?:  &(?=(^ old) =(etag.u.old etag.e))  c
  =/  seq=@ud  +(seq.c)
  =.  seq.e  seq
  %_  c
    seq      seq
    entries  (~(put by entries.c) uid.e e)
    log      (put:on-log log.c seq [uid.e %put])
  ==
++  del-entry
  |=  [c=cal =uid]
  ^-  cal
  =/  old=(unit entry)  (~(get by entries.c) uid)
  ?~  old  c
  =/  seq=@ud  +(seq.c)
  =.  c
    %_  c
      seq      seq
      entries  (~(del by entries.c) uid)
      log      (put:on-log log.c seq [uid %del])
    ==
  (restamp c (parent-of u.old))
::  +parent-of: the uid an override child belongs to
++  parent-of
  |=  e=entry
  ^-  (unit uid)
  |-
  ?~  props.e  ~
  ?:  =('X-GRUBBERY-PARENT' k.i.props.e)  `v.i.props.e
  $(props.e t.props.e)
::  +kids-of: a parent's override children
++  kids-of
  |=  [c=cal par=uid]
  ^-  (list entry)
  (skim ~(val by entries.c) |=(e=entry =(`par (parent-of e))))
::  +restamp: a parent carries a stamp over its children's etags, so a
::  change to one child changes the parent too: the parent is logged and
::  its etag moves, and every client, remote and peer that reads the
::  object whole sees the moved instance
++  restamp
  |=  [c=cal par=(unit uid)]
  ^-  cal
  ?~  par  c
  =/  p=(unit entry)  (~(get by entries.c) u.par)
  ?~  p  c
  =/  kids=(list entry)  (kids-of c u.par)
  =/  rest=props  (skip props.u.p |=([k=@t *] =('X-GRUBBERY-KIDS' k)))
  =/  ps=props
    ?~  kids  rest
    [['X-GRUBBERY-KIDS' (scot %uw (sham (sort (turn kids |=(x=entry etag.x)) aor)))] rest]
  (put-one c u.p(props ps))
::  +find-entry: which calendar holds a uid, and the entry
++  find-entry
  |=  [c=calendar =uid]
  ^-  (unit [id=@ta =entry])
  =/  cs=(list [id=@ta k=cal])  ~(tap by cals.c)
  |-
  ?~  cs  ~
  =/  e=(unit entry)  (~(get by entries.k.i.cs) uid)
  ?^  e  `[id.i.cs u.e]
  $(cs t.cs)
::  +entries-all, +events-all: every calendar flattened, keyed by uid. The
::  inflation engine and the window contract are written over events by
::  id; a uid is that id now. A uid two calendars hold is one of them,
::  and home is the calendar that copy is in.
++  entries-all
  |=  c=calendar
  ^-  (map uid [home=@ta e=entry])
  %-  ~(gas by *(map uid [home=@ta e=entry]))
  %-  zing
  %+  turn  ~(tap by cals.c)
  |=  [home=@ta k=cal]
  (turn ~(tap by entries.k) |=([u=uid e=entry] [u home e]))
++  events-all
  |=  c=calendar
  ^-  (map eid event)
  (~(run by (entries-all c)) |=([* e=entry] event.e))
::
::  dead-run stops rules gone quiet (once exhausted, unreachable
::  dates); fuel stops high-frequency rules exploding the index
::
++  max-dead  400
++  max-live  10.000
::  how many indices one walk looks at, live or dead: a rule whose
::  slots are mostly dead would otherwise walk max-live times max-dead
++  max-work  20.000
::
++  da-to-ms  |=(d=@da `@ud`?:((lth d ~1970.1.1) 0 (div (mul (sub d ~1970.1.1) 1.000) ~s1)))
::  +ms-json: a moment as unix ms, below zero before 1970 (+da-to-ms
::  floors there): a birthday from 1950 goes to the page and back as it
::  came, not as the 1st of January 1970
++  ms-json
  |=  d=@da
  ^-  json
  ?.  (lth d ~1970.1.1)  (numb:enjs:format (da-to-ms d))
  [%n (crip (weld "-" (a-co:co (div (mul (sub ~1970.1.1 d) 1.000) ~s1))))]
::
++  put-ref
  |=  [o=order at=@da r=ref]
  ^-  order
  =/  cur=(set ref)  (fall (get:on-order o at) ~)
  (put:on-order o at (~(put in cur) r))
::  +del-ref: a ref out of the set at a moment; a moment left empty goes
++  del-ref
  |=  [o=order at=@da r=ref]
  ^-  order
  =/  cur=(set ref)  (fall (get:on-order o at) ~)
  =/  nxt=(set ref)  (~(del in cur) r)
  ?~  nxt  +:(del:on-order o at)
  (put:on-order o at nxt)
::  +del-spans: a ref out of both edges +add-spans entered it at
++  del-spans
  |=  [o=order r=ref]
  ^-  order
  =.  o  (del-ref o l.span.r r)
  ?:  =(l.span.r r.span.r)  o
  (del-ref o r.span.r r)
::  +add-spans: index every realization of one occurrence, both edges
::
++  add-spans
  |=  [o=order id=eid idx=@ud spans=(list span)]
  ^-  order
  ?~  spans  o
  =.  o  (put-ref o l.i.spans [id idx i.spans])
  =?  o  !=(l.i.spans r.i.spans)
    (put-ref o r.i.spans [id idx i.spans])
  $(spans t.spans)
::  +dress-timed: a naive wall moment -> its UTC span, per zone+fin,
::  each end placed as RFC 5545 3.3.5 says (+place:rules): a fall-back
::  overlap is its first instant, a spring-forward gap shifts forward.
::
++  dress-timed
  |=  [zone=(unit @t) =fin moment=@da]
  ^-  (list span)
  =/  l=(unit @da)  (place:rules zone moment)
  ?~  l  ~
  ?-    -.fin
      ::  end relative: the start + the duration
      %dur  ~[[u.l (add u.l d.fin)]]
  ::
      ::  end absolute: the wall-clock end placed the same way. single
      ::  (non-recurring) events only.
      %to
    =/  r=(unit @da)  (place:rules zone end.fin)
    ?~  r  ~
    ~[[u.l (max u.l u.r)]]
  ==
::  +dress-allday: a naive moment -> one UTC-date span of N days
::
++  dress-allday
  |=  [days=@ud moment=@da]
  ^-  span
  =/  l=@da  (day-floor:rules moment)
  [l (add l (mul (max 1 days) ~d1))]
::  +inflate: build the order index for all events through thru.
::  stops records, per event, where a fuel-capped walk ended short
::  of thru — the honest per-event walls. kind-for names a rule kind;
::  zone is the calendar's, where a task due at a moment sits.
::
++  inflate
  |=  [events=(map eid event) kind-for=$-(rail:tarball (unit kind:rules)) thru=@da zone=(unit @t)]
  ^-  [stops=(map eid @da) =order]
  =/  out=order  ~
  =/  stops=(map eid @da)  ~
  =/  todo=(list [=eid =event])  ~(tap by events)
  |-
  ?~  todo  [stops out]
  =/  id=eid  eid.i.todo
  =/  ev=event  event.i.todo
  =/  res=[=order stop=(unit @da)]
    ?-    -.ev
        %date
      [(inflate-date out id month.ev day.ev thru) ~]
    ::  a task sits on the day it is due: a date (UTC midnight) is that
    ::  day, a moment the day it falls on where the calendar is.
    ::  Undated, it is only in the list.
        %todo
      ?~  due.ev  [out ~]
      =/  d=@da  u.due.ev
      =/  l=@da  (day-floor:rules ?:(=(d (day-floor:rules d)) d (wall:rules zone d)))
      [(add-spans out id 0 ~[[l (add l ~d1)]]) ~]
    ::
        %timed
      =/  k=(unit kind:rules)  (kind-for kind.recur.ev)
      ?~  k  [out ~]
      %^    walk-recur
          [out id recur.ev bound.ev u.k thru]
        idx=0  ^-  $-(@da (list span))
      |=(m=@da (dress-timed zone.ev fin.ev m))
    ::
        %allday
      =/  k=(unit kind:rules)  (kind-for kind.recur.ev)
      ?~  k  [out ~]
      %^    walk-recur
          [out id recur.ev bound.ev u.k thru]
        idx=0  ^-  $-(@da (list span))
      |=(m=@da ~[(dress-allday days.ev m)])
    ==
  =.  out  order.res
  =?  stops  ?=(^ stop.res)  (~(put by stops) id u.stop.res)
  $(todo t.todo)
::  +walk-recur: walk idx forward from the anchor, dressing each live
::  moment, until it passes thru or the dead/fuel/work guards trip.
::  stop is the last walked moment (the anchor when none was live) when
::  fuel or work ran out short of thru, the event's coverage truly ends
::  there. ~ = fully walked (passed thru, hit its count, or the rule
::  exhausted).
::
++  walk-recur
  |=  $:  [out=order id=eid =recur =bound k=kind:rules thru=@da]
          idx=@ud  dress=$-(@da (list span))
      ==
  ^-  [order (unit @da)]
  =/  dead=@ud  0
  =/  fuel=@ud  max-live
  =/  work=@ud  max-work
  =/  last=(unit @da)  ~
  =|  buf=(list (unit @da))
  |-
  ?:  =(0 fuel)  [out last]
  ?:  =(0 work)  [out `(fall last start.recur)]
  ?:  (gth dead max-dead)  [out ~]
  ?:  &(?=(^ dom.bound) (gte idx u.dom.bound))  [out ~]
  ::  a once event has index 0 and no other: no dead run to wait out
  ?:  &(=(%once name.kind.recur) (gth idx 0))  [out ~]
  ::  moments come a batch at a time, so the kind's memos live through it
  =?  buf  ?=(~ buf)  (moments-at k args.recur start.recur (gulf idx (add idx (min 63 idx))))
  =/  moment=(unit @da)  ?~(buf ~ i.buf)
  =.  buf  ?~(buf ~ t.buf)
  =.  work  (dec work)
  ?~  moment  $(idx +(idx), dead +(dead))
  ?:  (gth u.moment thru)  [out ~]
  ?:  (~(has in except.bound) idx)
    $(idx +(idx), dead 0, fuel (dec fuel), last `u.moment)
  ::  a zone the dresser cannot place goes quiet, not down
  =/  spans=(unit _(dress u.moment))  (mole |.((dress u.moment)))
  ?~  spans  $(idx +(idx), dead +(dead))
  =.  out  (add-spans out id idx u.spans)
  $(idx +(idx), dead 0, fuel (dec fuel), last `u.moment)
::  +moments-at: a kind's moment at each index, as the walks read them (~
::  where it has none or crashes). One mole holds the batch: a mole that
::  returns drops the memos its kind made, so a mole per index re-did a
::  rule's expensive parts at every one. Only a batch that crashes is
::  retried an index at a time.
::
++  moments-at
  |=  [k=kind:rules args=(map @t json) start=@da idxs=(list @ud)]
  ^-  (list (unit @da))
  =/  all=(unit (list (unit @da)))
    (mole |.((turn idxs |=(i=@ud (k args start i)))))
  ?^  all  u.all
  (turn idxs |=(i=@ud (fall (mole |.((k args start i))) ~)))
::  +inflate-date: a bare [month day] enumerated per year across
::  [1970, year-of-thru]. idx = year - 1970, a stable per-year handle.
::  Surfaces in past windows because it walks from 1970 forward.
::
++  inflate-date
  |=  [out=order id=eid month=@ud day=@ud thru=@da]
  ^-  order
  =/  y0=@ud  1.970
  ::  a far thru (a stored horizon from before it was capped) walks no
  ::  further than max-live years
  =/  y1=@ud  (min y:(yore thru) (add y0 max-live))
  =/  y=@ud  y0
  |-
  ?:  (gth y y1)  out
  =/  d=(unit @da)  (on-date:rules y month day)
  =?  out  ?=(^ d)
    (add-spans out id (sub y y0) ~[[u.d (add u.d ~d1)]])
  $(y +(y))
::  +window: refs whose span overlaps [from to], deduplicated. Edges
::  inside the window are the fast path; spans reaching in from the
::  left (including ones containing the whole window) are found by
::  scanning entries before from and keeping those whose stored right
::  edge crosses into it. Exact — no length bound.
::
++  window
  |=  [o=order from=@da to=@da]
  ^-  (set ref)
  =/  hits=(set ref)
    %+  roll  (tap:on-order (lot:on-order o `(unit @da)`[~ `@da`?:(=(0 from) 0 (dec from))] `(add to 1)))
    |=  [[@da refs=(set ref)] acc=(set ref)]
    (~(uni in acc) refs)
  =/  left=(list [@da (set ref)])  (tap:on-order (lot:on-order o ~ `from))
  =.  hits
    |-  ^-  (set ref)
    ?~  left  hits
    =/  rs=(list ref)  ~(tap in +.i.left)
    |-
    ?~  rs  ^$(left t.left)
    =?  hits  (gte r.span.i.rs from)  (~(put in hits) i.rs)
    $(rs t.rs)
  ::  exact overlap: spans are [l r) — r is exclusive, an event
  ::  ending at from is over — and windows are [from to). keep
  ::  zero-length instants sitting exactly on from.
  %-  ~(gas in *(set ref))
  %+  skim  ~(tap in hits)
  |=  r=ref
  ?&  (lth l.span.r to)
      ?|  (gth r.span.r from)
          &(=(l.span.r r.span.r) (gte r.span.r from))
  ==  ==
::  +all-day: does this event render in date-space (no zone)?
::
++  all-day  |=(e=event ?=(?(%allday %date %todo) -.e))
::  +meta-of: an event's display payload, whatever its shape
++  meta-of
  |=  e=event
  ^-  meta
  ?-(-.e %timed meta.e, %allday meta.e, %date meta.e, %todo meta.e)
::  +put-meta: the event with its meta replaced
++  put-meta
  |=  [e=event m=meta]
  ^-  event
  ?-(-.e %timed e(meta m), %allday e(meta m), %date e(meta m), %todo e(meta m))
::  +meta-tags: the tags on an event (meta `tags`, a list of strings)
++  meta-tags
  |=  m=meta
  ^-  (list @t)
  =/  j=(unit json)  (~(get by m) 'tags')
  ?.  ?=([~ %a *] j)  ~
  (murn p.u.j |=(x=json ?:(?=([%s *] x) `p.x ~)))
::  +meta-str: a string key from a meta map, '' when absent
++  meta-str
  |=  [m=meta k=@t]
  ^-  @t
  =/  j=(unit json)  (~(get by m) k)
  ?.(?=([~ %s *] j) '' p.u.j)
::  +meta-priority: a task's priority (RFC 5545 PRIORITY: 1 highest, 9
::  lowest), 0 when none or unreadable
++  meta-priority
  |=  m=meta
  ^-  @ud
  =/  j=(unit json)  (~(get by m) 'priority')
  ?.  ?=([~ %n *] j)  0
  =/  n=(unit @ud)  (rush p.u.j dem)
  ?:(|(?=(~ n) (gth u.n 9)) 0 u.n)
::  +except-json: the occurrence indices a repeat has dropped. A client
::  that asked for a skip reads this back to see that the skip took;
::  the poke itself is silent, so this is the only proof there is.
::
++  except-json
  |=  except=(set @ud)
  ^-  json
  [%a (turn (sort ~(tap in except) lth) |=(i=@ud `json`(numb:enjs:format i)))]
::  +recur-json: kind + anchor + args. args pass through verbatim —
::  the kind file is the only place that knows what they mean.
::
++  recur-json
  |=  =recur
  ^-  (list [@t json])
  :~  ['kind' s+name.kind.recur]
      ['start_ms' (ms-json start.recur)]
      ['args' [%o args.recur]]
  ==
::  +event-json: full event breakdown for the edit form — the
::  reverse of the nexus parser, per category.
::
++  event-json
  |=  [id=@ta e=event]
  ^-  json
  =/  m=meta  (meta-of e)
  =/  common=(list [@t json])
    :~  ['id' s+id]
        ['cat' s+-.e]
        ['meta' [%o m]]
    ==
  =/  rest=(list [@t json])
    ?-    -.e
        %date
      :~  ['month' (numb:enjs:format month.e)]
          ['day' (numb:enjs:format day.e)]
      ==
    ::
        %todo
      :~  ['due_ms' ?~(due.e ~ (ms-json u.due.e))]
          ['done_ms' ?~(done.e ~ (numb:enjs:format (da-to-ms u.done.e)))]
          ['done' b+?=(^ done.e)]
          ['priority' (numb:enjs:format (meta-priority m))]
      ==
    ::
        %timed
      =/  fin-fields=(list [@t json])
        ?-  -.fin.e
          %dur  ~[['fin' s+'dur'] ['dur_min' (numb:enjs:format (div d.fin.e ~m1))]]
          %to   ~[['fin' s+'to'] ['end_ms' (ms-json end.fin.e)]]
        ==
      ;:  weld
        (recur-json recur.e)
        ^-  (list [@t json])
        :~  ['zone' `json`?~(zone.e s+'none' s+u.zone.e)]
            ::  the index bound, not how many occurrences (an RRULE has slots
            ::  with none): event.json gives that (+count-of in lib/ics)
            ['count' (numb:enjs:format (fall dom.bound.e 0))]
            ['except' (except-json except.bound.e)]
        ==
        fin-fields
      ==
    ::
        %allday
      %+  weld  (recur-json recur.e)
      :~  ['span_days' (numb:enjs:format days.e)]
          ['count' (numb:enjs:format (fall dom.bound.e 0))]
          ['except' (except-json except.bound.e)]
      ==
    ==
  [%o (~(gas by *(map @t json)) (weld common rest))]
::  +alarms-json: an entry's alarms as a client reads them, one object
::  per alarm by its trigger. s is whole seconds: a @dr can be finer than
::  a minute, and what CalDAV gave is kept
++  alarms-json
  |=  l=(list alarm)
  ^-  json
  [%a (turn l alarm-json)]
++  alarm-json
  |=  a=alarm
  ^-  json
  %-  pairs:enjs:format
  ^-  (list [@t json])
  :-  ['desc' s+desc.a]
  ^-  (list [@t json])
  ?-  -.trigger.a
    %rel  ~[['kind' s+'before'] ['s' (numb:enjs:format (div before.trigger.a ~s1))]]
    %abs  ~[['kind' s+'at'] ['at_ms' (numb:enjs:format (da-to-ms at.trigger.a))]]
      %off
    :~  ['kind' s+'offset']
        ['from' s+?:(end.trigger.a 'end' 'start')]
        ['after' b+late.trigger.a]
        ['s' (numb:enjs:format (div d.trigger.a ~s1))]
    ==
  ==
::  +calendar-json: whole-calendar display codec for the mark
::
++  calendar-json
  |=  c=calendar
  ^-  json
  =.  c  (ensure-default c)
  %-  pairs:enjs:format
  :~  ['title' s+title.c]
      ['zone' ?~(zone.c ~ s+u.zone.c)]
      ['horizon_days' (numb:enjs:format (div horizon.c ~d1))]
      :-  'calendars'
      :-  %a
      %+  turn  ~(tap by cals.c)
      |=  [id=@ta k=cal]
      %-  pairs:enjs:format
      :~  ['id' s+id]
          ['name' s+name.props.k]
          ['color' s+color.props.k]
          ['kind' s+kind.props.k]
          ['seq' (numb:enjs:format seq.k)]
          ['count' (numb:enjs:format ~(wyt by entries.k))]
      ==
      :-  'events'
      :-  %a
      %+  turn  ~(tap by (entries-all c))
      |=  [u=uid home=@ta e=entry]
      ^-  json
      =/  base=json  (event-json u event.e)
      ?.  ?=([%o *] base)  base
      :-  %o
      %-  ~(gas by p.base)
      ::  home, the calendar this copy is in, is what a poke names to
      ::  say which copy. Not cal: orrery reads a cal here, empty so
      ::  far, into its seen keys, and filling it would make it say
      ::  every event again
      :~  ['uid' s+u]
          ['home' s+home]
          ['etag' s+etag.e]
          ['seq' (numb:enjs:format seq.e)]
      ==
  ==
--
