::  rrule: RFC 5545 RRULE text as a rule kind
::
::  The engine asks a kind one question: what is occurrence idx of this
::  rule, anchored at start? Answering it in closed form is what keeps the
::  index walk linear, so the rule is read as periods (the day, week, month
::  or year of the start, advanced INTERVAL at a time) each holding a small
::  sorted list of candidate days from the BY-parts. idx names a period and
::  a slot in it. Every period has the same slots; one that names a day
::  the period does not have (the 31st of April, a fifth Monday, a 13th
::  that is not a Friday) is ~, which the engine treats as a dead index.
::
::  Read: FREQ DAILY|WEEKLY|MONTHLY|YEARLY, INTERVAL, COUNT, UNTIL, BYDAY
::  (with ordinals), BYMONTHDAY (negative from the end), BYMONTH, WKST.
::  BYMONTH limits DAILY, WEEKLY and MONTHLY; BYDAY and BYMONTHDAY limit
::  DAILY; BYDAY limits MONTHLY's BYMONTHDAY. Anything else present
::  (BYHOUR, BYMINUTE, BYSECOND, BYSETPOS, BYWEEKNO, BYYEARDAY, SECONDLY,
::  MINUTELY, HOURLY, a YEARLY BYDAY ordinal with no BYMONTH) makes +parse
::  answer ~: the rule is kept as text by whoever holds it and produces
::  no occurrences here, rather than wrong ones.
::
::  COUNT counts occurrences, not slots: the caller bounds idx with
::  +count-dom, and +dom-count turns a bound back into a COUNT.
::
/<  rules  /lib/rules.hoon
|%
+$  freq   ?(%daily %weekly %monthly %yearly)
+$  byday  [ord=(unit @sd) day=wkd:rules]
+$  rule
  $:  =freq
      interval=@ud
      count=(unit @ud)
      until=(unit @da)
      byday=(list byday)
      bymonthday=(list @sd)
      bymonth=(list @ud)
      wkst=wkd:rules
  ==
++  supported
  ^-  (set @t)
  (sy ~['FREQ' 'INTERVAL' 'COUNT' 'UNTIL' 'BYDAY' 'BYMONTHDAY' 'BYMONTH' 'WKST'])
::  +parse: RRULE text to a rule, ~ when malformed or unsupported.
::  A rule's cost is paid per occurrence, so its size is capped: text
::  past 1024 bytes, or a BY-list longer than any real rule needs, is
::  unsupported (~) rather than a walk that sorts thousands of
::  candidates at every step.
++  parse
  |=  t=@t
  ^-  (unit rule)
  ?:  (gth (met 3 t) 1.024)  ~
  =/  parts=(list [k=@t v=@t])
    %+  murn  (split ';' t)
    |=  p=@t
    =/  kv=(list @t)  (split '=' p)
    ?.  ?=([@ @ ~] kv)  ~
    `[(crip (cuss (trip i.kv))) i.t.kv]
  ::  an X- part is a client's own note (Evolution's X-EVOLUTION-ENDDATE):
  ::  left out, not a reason to drop the whole series
  =.  parts  (skip parts |=([k=@t *] =("X-" (scag 2 (trip k)))))
  ?:  (lien parts |=([k=@t *] !(~(has in supported) k)))  ~
  =/  get  |=(k=@t ^-((unit @t) (bind (find-part parts k) |=([* v=@t] v))))
  ::  an enumerated value is case-insensitive (RFC 5545 3.1), as a key is
  =/  fq=(unit @t)  (bind (get 'FREQ') |=(v=@t (crip (cuss (trip v)))))
  ?~  fq  ~
  =/  fr=(unit freq)
    ?:  =('DAILY' u.fq)    `%daily
    ?:  =('WEEKLY' u.fq)   `%weekly
    ?:  =('MONTHLY' u.fq)  `%monthly
    ?:  =('YEARLY' u.fq)   `%yearly
    ~
  ?~  fr  ~
  =/  interval=@ud  (max 1 (fall (bind (get 'INTERVAL') |=(v=@t (fall (rush v dem) 1))) 1))
  ::  DAILY limited by BYDAY (Thunderbird's "every weekday") is WEEKLY on
  ::  those days, every slot a live one; with a BYMONTHDAY too (Friday the
  ::  13th) it is MONTHLY on those days, BYDAY a limit: a slot a day would
  ::  pass a year of dead ones between two. With an INTERVAL it stays
  ::  DAILY, BYDAY a limit (+occurrence)
  =/  daily-by=?  &(=(%daily u.fr) ?=(^ (get 'BYDAY')) =(1 interval))
  =/  daily-md=?  &(daily-by ?=(^ (get 'BYMONTHDAY')))
  ::  DAILY limited by BYMONTH and BYMONTHDAY (the 29th of February) is
  ::  YEARLY on those days: a day a slot would pass years of dead ones
  =/  daily-ym=?
    &(=(%daily u.fr) =(1 interval) ?=(^ (get 'BYMONTH')) ?=(^ (get 'BYMONTHDAY')))
  =/  =freq  ?:(daily-md %monthly ?:(daily-ym %yearly ?:(daily-by %weekly u.fr)))
  =/  count=(unit @ud)  (bind (get 'COUNT') |=(v=@t (fall (rush v dem) 0)))
  =/  until=(unit @da)  (bind (get 'UNTIL') parse-until)
  ::  each BY-list once (MO,MO is one Monday), in a set's order: the
  ::  walk sorts what they name
  =/  byday=(list byday)
    %-  sort  :_  aor
    %~  tap  in  %-  silt
    %+  murn  (fall (bind (get 'BYDAY') |=(v=@t (split ',' v))) ~)
    parse-byday
  =/  bymonthday=(list @sd)
    %-  sort  :_  aor
    %~  tap  in  %-  silt
    %+  murn  (fall (bind (get 'BYMONTHDAY') |=(v=@t (split ',' v))) ~)
    parse-signed
  =/  bymonth=(list @ud)
    %-  sort  :_  lth
    %~  tap  in  %-  silt
    %+  murn  (fall (bind (get 'BYMONTH') |=(v=@t (split ',' v))) ~)
    |=(v=@t (rush v dem))
  ?:  |((gth (lent byday) 64) (gth (lent bymonthday) 62) (gth (lent bymonth) 12))  ~
  ::  the work a month holds: a BYDAY without an ordinal is five slots,
  ::  and with a BYMONTHDAY each day it names is checked against every
  ::  BYDAY, so the two multiply. A yearly rule does that for each of its
  ::  months (all twelve when it names a BYMONTHDAY or BYDAY). Past 500 a
  ::  walk spends its time sorting and checking, the longest an ordinary
  ::  rule needs is a BYMONTH of twelve with 31 days or 25 weekdays.
  =/  days=@ud  (roll byday |=([b=^byday n=@ud] (add n ?~(ord.b 5 1))))
  =/  month=@ud
    ?~  bymonthday  days
    (mul (lent bymonthday) (max 1 (lent byday)))
  =/  work=@ud
    ?.  =(%yearly freq)  month
    %+  mul  month
    ?^  bymonth  (lent bymonth)
    ?:(|(?=(^ bymonthday) ?=(^ byday)) 12 1)
  ?:  |((gth days 70) (gth work 500))  ~
  =/  wkst=wkd:rules  (fall (biff (get 'WKST') parse-wkd) %mon)
  ::  the 20th Monday of the year is not read here
  ?:  &(=(%yearly freq) ?=(~ bymonth) (lien byday |=(b=^byday ?=(^ ord.b))))  ~
  `[freq interval count until byday bymonthday bymonth wkst]
++  find-part
  |=  [parts=(list [k=@t v=@t]) k=@t]
  ^-  (unit [@t @t])
  ?~  parts  ~
  ?:(=(k k.i.parts) `i.parts $(parts t.parts))
++  split
  |=  [sep=@t t=@t]
  ^-  (list @t)
  =/  s=tape  (trip t)
  =/  c=@t  sep
  =|  cur=tape
  =|  out=(list @t)
  |-
  ?~  s  (flop [(crip (flop cur)) out])
  ?:  =(i.s c)  $(s t.s, cur ~, out [(crip (flop cur)) out])
  $(s t.s, cur [i.s cur])
++  parse-wkd
  |=  v=@t
  ^-  (unit wkd:rules)
  ?+  (crip (cuss (trip v)))  ~
    %'MO'  `%mon
    %'TU'  `%tue
    %'WE'  `%wed
    %'TH'  `%thu
    %'FR'  `%fri
    %'SA'  `%sat
    %'SU'  `%sun
  ==
::  +parse-byday: "MO", "2TU", "-1FR"
++  parse-byday
  |=  v=@t
  ^-  (unit byday)
  =/  s=tape  (trip v)
  ?:  (lth (lent s) 2)  ~
  =/  day=(unit wkd:rules)  (parse-wkd (crip (slag (sub (lent s) 2) s)))
  ?~  day  ~
  =/  head=tape  (scag (sub (lent s) 2) s)
  ?~  head  `[~ u.day]
  =/  ord=(unit @sd)  (parse-signed (crip head))
  ?~  ord  ~
  ?:  =(--0 u.ord)  ~
  `[ord u.day]
++  parse-signed
  |=  v=@t
  ^-  (unit @sd)
  =/  s=tape  (trip v)
  ?~  s  ~
  ?:  =('-' i.s)
    (bind (rush (crip t.s) dem) |=(n=@ud (new:si | n)))
  ?:  =('+' i.s)
    (bind (rush (crip t.s) dem) |=(n=@ud (new:si & n)))
  (bind (rush v dem) |=(n=@ud (new:si & n)))
::  +parse-until: YYYYMMDD or YYYYMMDDTHHMMSS[Z], read as UTC
++  parse-until
  |=  v=@t
  ^-  @da
  =/  s=tape  (trip v)
  =/  num  |=(t=tape ^-(@ud (fall (rush (crip t) dem) 0)))
  ?:  (lth (lent s) 8)  *@da
  =/  y=@ud  (num (scag 4 s))
  =/  m=@ud  (num (scag 2 (slag 4 s)))
  =/  d=@ud  (num (scag 2 (slag 6 s)))
  =/  base=@da  (fall (on-date:rules y m d) *@da)
  ?:  (lth (lent s) 15)  base
  =/  hh=@ud  (num (scag 2 (slag 9 s)))
  =/  mm=@ud  (num (scag 2 (slag 11 s)))
  =/  ss=@ud  (num (scag 2 (slag 13 s)))
  :(add base (mul hh ~h1) (mul mm ~m1) (mul ss ~s1))
::  +occurrence: occurrence idx of the rule anchored at start, as a naive
::  moment carrying start's time of day, or ~.
++  occurrence
  |=  [r=rule start=@da idx=@ud]
  ^-  (unit @da)
  =/  day0=@da  (day-floor:rules start)
  =/  tod=@dr  (sub start day0)
  =/  got=(unit @da)
    ?-  freq.r
      %daily    `(add day0 (mul ~d1 (mul interval.r idx)))
      %weekly   (weekly r day0 idx)
      %monthly  (monthly r day0 idx)
      %yearly   (yearly r day0 idx)
    ==
  ?~  got  ~
  ?.  (limits r u.got)  ~
  =/  at=@da  (add u.got tod)
  ?:  &(?=(^ until.r) (gth at u.until.r))  ~
  ?:  (lth at start)  ~
  `at
::  +limits: a day the BY-parts that limit (not expand) this FREQ allow
++  limits
  |=  [r=rule d=@da]
  ^-  ?
  =/  =date  (yore d)
  ?&  |(=(~ bymonth.r) ?=(%yearly freq.r) ?=(^ (find ~[m.date] bymonth.r)))
      |(!?=(%daily freq.r) =(~ byday.r) (lien byday.r |=(b=byday =((wkd-num:rules day.b) (weekday:rules d)))))
      ?|  !?=(%daily freq.r)
          =(~ bymonthday.r)
          %+  lien  bymonthday.r
          |=(n=@sd =(`d (on-date:rules y.date m.date (resolve-dom n (days-in-month:rules y.date m.date)))))
      ==
  ==
::  +resolve-dom: a BYMONTHDAY in a month of len days (-1 is the last)
++  resolve-dom
  |=  [n=@sd len=@ud]
  ^-  @ud
  ?:  (syn:si n)  (abs:si n)
  ?:  (gth (abs:si n) len)  0
  (sub +(len) (abs:si n))
::  +max-idx: how far +count-dom and +dom-count walk. A COUNT comes from
::  anyone who can hand us an event (a share peer, a followed server, a
::  Google invite), and each step is one occurrence: COUNT=99999999999
::  would hold the ship for days, and mole bounds a crash, not a loop.
::  The index cap +apply-until already has: a series longer than that
::  ends there (10.000 days is 27 years of a daily event).
++  max-idx  10.000
::  +count-dom: the index bound that holds a rule's first n occurrences
++  count-dom
  |=  [r=rule start=@da n=@ud]
  ^-  @ud
  =|  [idx=@ud got=@ud dead=@ud]
  |-
  ?:  |(=(got n) (gth dead 400) (gte idx max-idx))  idx
  ?~  (occurrence r start idx)  $(idx +(idx), dead +(dead))
  $(idx +(idx), got +(got), dead 0)
::  +dom-count: how many occurrences lie below an index bound (walked no
::  further than +max-idx)
++  dom-count
  |=  [r=rule start=@da dom=@ud]
  ^-  @ud
  =|  [idx=@ud got=@ud]
  =.  dom  (min dom max-idx)
  |-
  ?:  (gte idx dom)  got
  $(idx +(idx), got ?~((occurrence r start idx) got +(got)))
::  +of-args-memo: +of-args remembered across calls. The walk asks the
::  kind for every index, and each ask used to parse the text again; the
::  gate's subject here is only args, so the same args hit the cache.
++  of-args-memo
  |=  args=(map @t json)
  ~+
  ::  args that cannot be read (a stored event from before they were
  ::  refused) are a rule this side cannot walk, not a crash
  (fall (mole |.((of-args args))) ~)
::  +of-args: the rule an rrule kind's args hold, as the kind reads it:
::  "until_naive" (unix ms) stands in for a UTC UNTIL read into a zone
++  of-args
  |=  args=(map @t json)
  ^-  (unit rule)
  =/  a  ~(. ja:rules args)
  =/  r=(unit rule)  (parse (str:a 'rrule'))
  ?~  r  ~
  =/  local=@ud  (num:a 'until_naive')
  ::  only for a rule that has an UNTIL to stand in for
  ?:  |(=(0 local) ?=(~ until.u.r))  r
  `u.r(until `(add ~1970.1.1 (div (mul local ~s1) 1.000)))
::  +weekly: the week of the start, per WKST; BYDAY as offsets from the
::  week's first day; days in that week before the start are not
::  occurrences, so idx counts from the first candidate on or after it.
++  weekly
  |=  [r=rule day0=@da idx=@ud]
  ^-  (unit @da)
  =/  wstart=@da
    (sub day0 (mul ~d1 (mod (sub (add (weekday:rules day0) 7) (wkd-num:rules wkst.r)) 7)))
  =/  offsets=(list @ud)
    %+  sort
      ?~  byday.r  ~[(mod (sub (add (weekday:rules day0) 7) (wkd-num:rules wkst.r)) 7)]
      %+  turn  byday.r
      |=(b=byday (mod (sub (add (wkd-num:rules day.b) 7) (wkd-num:rules wkst.r)) 7))
    lth
  =/  n=@ud  (lent offsets)
  ?:  =(0 n)  ~
  =/  pre=@ud  (lent (skim offsets |=(o=@ud (lth (add wstart (mul o ~d1)) day0))))
  =/  g=@ud  (add idx pre)
  =/  period=@ud  (div g n)
  =/  slot=@ud  (snag (mod g n) offsets)
  `(add wstart (mul ~d1 (add (mul 7 (mul interval.r period)) slot)))
::  +month-candidates: the days of [y m] a monthly rule names, sorted
++  month-candidates
  |=  [r=rule y=@ud m=@ud default-dom=@ud]
  ~+
  ^-  (list (unit @da))
  =/  len=@ud  (days-in-month:rules y m)
  ?^  bymonthday.r
    ::  sorted by the day each names in this month, not by magnitude:
    ::  15,-1 is the 15th then the last. A day the month lacks (31 in
    ::  April), or one BYDAY does not name (a 13th that is not a Friday),
    ::  is ~ and sorts last.
    %-  sort-days
    %+  turn  bymonthday.r
    |=  n=@sd
    =/  d=(unit @da)  (on-date:rules y m (resolve-dom n len))
    ?~  d  ~
    ?:  |(=(~ byday.r) (lien byday.r |=(b=byday (named y m u.d b))))  d
    ~
  ?^  byday.r
    %-  sort-days
    %-  zing
    %+  turn  byday.r
    |=  b=byday
    ^-  (list (unit @da))
    ?^  ord.b
      ~[(nth-of-month y m u.ord.b day.b)]
    %+  turn  (gulf 1 5)
    |=(k=@ud (nth-of-month y m (new:si & k) day.b))
  ~[(on-date:rules y m default-dom)]
::  +sort-days: days in order, a slot the month lacks last. It stays, so
::  every month has as many slots as the rule names (a fifth Monday is a
::  slot in every month, live in some).
::  The same day named twice (BYMONTHDAY=30,-1 in a 30-day month, MO
::  with 1MO) is one occurrence: the second is a slot with none.
++  sort-days
  |=  l=(list (unit @da))
  ^-  (list (unit @da))
  =/  by
    |=  [a=(unit @da) b=(unit @da)]
    ?~  a  |
    ?~  b  &
    (lth u.a u.b)
  =/  s=(list (unit @da))  (sort l by)
  =|  prev=(unit @da)
  =|  out=(list (unit @da))
  |-
  ?~  s  (sort (flop out) by)
  ?:  &(?=(^ i.s) =(i.s prev))  $(s t.s, out [~ out])
  $(s t.s, out [i.s out], prev i.s)
::  +named: is day d of [y m] one a BYDAY names (its weekday, and its
::  ordinal in the month when it has one)
++  named
  |=  [y=@ud m=@ud d=@da b=byday]
  ^-  ?
  ?^  ord.b  =(`d (nth-of-month y m u.ord.b day.b))
  =((wkd-num:rules day.b) (weekday:rules d))
::  +nth-of-month: the ord-th weekday of a month, negative from the end
++  nth-of-month
  |=  [y=@ud m=@ud ord=@sd w=wkd:rules]
  ^-  (unit @da)
  =/  n=@ud  (abs:si ord)
  ?:  |(=(0 n) (gth n 5))  ~
  =/  first=@da  (year [[%.y y] m 1 0 0 0 ~])
  =/  len=@ud  (days-in-month:rules y m)
  ?:  (syn:si ord)
    =/  shift=@ud  (mod (sub (add (wkd-num:rules w) 7) (weekday:rules first)) 7)
    =/  dom=@ud  (add +(shift) (mul 7 (dec n)))
    ?:((gth dom len) ~ (on-date:rules y m dom))
  =/  last=@da  (add first (mul ~d1 (dec len)))
  =/  back=@ud  (mod (sub (add (weekday:rules last) 7) (wkd-num:rules w)) 7)
  =/  dom-last=@ud  (sub len back)
  ?:  (lth dom-last (mul 7 (dec n)))  ~
  (on-date:rules y m (sub dom-last (mul 7 (dec n))))
::  +month-lead: the slots in the start's month, and how many fall before
::  the start. The same at every index of a walk, so remembered.
++  month-lead
  |=  [r=rule day0=@da]
  ~+
  ^-  [n=@ud pre=@ud]
  =/  =date  (yore day0)
  =/  cand0=(list (unit @da))  (month-candidates r y.date m.date d.t.date)
  [(lent cand0) (lent (skim cand0 |=(u=(unit @da) &(?=(^ u) (lth u.u day0)))))]
++  year-lead
  |=  [r=rule day0=@da months=(list @ud)]
  ~+
  ^-  [n=@ud pre=@ud]
  =/  =date  (yore day0)
  =/  cand0=(list (unit @da))  (year-candidates r y.date months d.t.date)
  [(lent cand0) (lent (skim cand0 |=(u=(unit @da) &(?=(^ u) (lth u.u day0)))))]
++  monthly
  |=  [r=rule day0=@da idx=@ud]
  ^-  (unit @da)
  =/  =date  (yore day0)
  =/  [n=@ud pre=@ud]  (month-lead r day0)
  ?:  =(0 n)  ~
  =/  g=@ud  (add idx pre)
  =/  period=@ud  (div g n)
  =/  [y=@ud m=@ud]  (month-add:rules y.date m.date (mul interval.r period))
  =/  cand=(list (unit @da))  (month-candidates r y m d.t.date)
  ?:  (gte (mod g n) (lent cand))  ~
  (snag (mod g n) cand)
::  +yearly: BYMONTH crossed with the monthly candidates of each. No
::  BYMONTH: every month when a BYMONTHDAY or BYDAY names days in it, else
::  the start's month and day.
++  yearly
  |=  [r=rule day0=@da idx=@ud]
  ^-  (unit @da)
  =/  =date  (yore day0)
  =/  months=(list @ud)
    ?^  bymonth.r  (sort bymonth.r lth)
    ?:  |(?=(^ bymonthday.r) ?=(^ byday.r))  (gulf 1 12)
    ~[m.date]
  =/  cands  |=(y=@ud (year-candidates r y months d.t.date))
  =/  [n=@ud pre=@ud]  (year-lead r day0 months)
  ?:  =(0 n)  ~
  =/  g=@ud  (add idx pre)
  =/  period=@ud  (div g n)
  =/  cand=(list (unit @da))  (cands (add y.date (mul interval.r period)))
  ?:  (gte (mod g n) (lent cand))  ~
  (snag (mod g n) cand)
::  +year-candidates: a year's slots, every month's in turn. Remembered:
::  a walk asks for the start's year at every index
++  year-candidates
  |=  [r=rule y=@ud months=(list @ud) dom=@ud]
  ~+
  ^-  (list (unit @da))
  %-  zing
  %+  turn  months
  |=(m=@ud (month-candidates r y m dom))
::  +wkd-text: a weekday as its RRULE two letters
++  wkd-text
  |=  w=wkd:rules
  ^-  tape
  ?-(w %mon "MO", %tue "TU", %wed "WE", %thu "TH", %fri "FR", %sat "SA", %sun "SU")
++  sep-join
  |=  [sep=tape ls=(list tape)]
  ^-  tape
  (zing (join sep ls))
--
