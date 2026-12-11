::  Unit tests for /lib/calendar-core: the nexus's pure arms. What a poke
::  may put in (the v18 class: nothing unreadable is stored), where an
::  edit or a move lands, a share edit's version check, what a sync pass
::  pushes and suppresses, CalDAV paths, and which feed events a sync
::  deletes.
::
/+  *test, core=calendar-core, cal=calendar, ics, dav, tarball, once=rules-once
|%
++  at  ~2026.11.2..10.00.00
++  ms  (da-to-ms:cal at)
++  obj  |=(l=(list [@t json]) ^-(json (pairs:enjs:format l)))
::  weld for json pairs: a dry gate, so a literal list is cast to the type
::  (weld is wet, and a literal ~[['k' s+'v']] mull-grows against it)
++  plus  |=([a=(list [@t json]) b=(list [@t json])] (weld a b))
++  meta  |=(n=@t ^-(json (obj ~[['name' s+n]])))
++  ev
  |=  n=@t
  ^-  event:cal
  [%timed [[/lib/rules %once] ~ at] ~ [%dur ~h1] [~ ~] (malt ~[['name' s+n]])]
++  ent  |=([n=@t u=@t] ^-(entry:cal [(ev n) u '' 0 ~ ~]))
::  a calendar with these calendars, each holding these entries
++  cals
  |=  l=(list [id=@ta es=(list entry:cal)])
  ^-  calendar:cal
  =/  c=calendar:cal  fresh-calendar:cal
  |-
  ?~  l  c
  =/  k=cal:cal  (roll es.i.l |=([e=entry:cal k=_fresh-cal:cal] (put-entry:cal k e)))
  $(l t.l, c c(cals (~(put by cals.c) id.i.l k)))
++  names
  |=  [c=calendar:cal id=@ta]
  ^-  (list @t)
  =/  k=(unit cal:cal)  (~(get by cals.c) id)
  ?~  k  ~
  (sort ~(tap in ~(key by entries.u.k)) aor)
::
::  ==  pokes
::
++  test-parse-event-refuses
  =/  base=(list [@t json])  ~[['cat' s+'allday'] ['start_ms' (numb:enjs:format ms)] ['span_days' (numb:enjs:format 1)]]
  ;:  weld
    ::  no name
    (expect-eq !>(~) !>((parse-event:core (obj (plus base ~[['kind' s+'once']])) ~)))
    ::  rrule args that are not text: refused, never stored
    %+  expect-eq  !>(~)
    !>((parse-event:core (obj (plus base ~[['meta' (meta 'x')] ['kind' s+'rrule'] ['args' (obj ~[['rrule' (numb:enjs:format 5)]])]])) ~))
    ::  a kind that is not a term, and no start
    (expect-eq !>(~) !>((parse-event:core (obj (plus base ~[['meta' (meta 'x')] ['kind' s+'Once!']])) ~)))
    (expect-eq !>(~) !>((parse-event:core (obj ~[['cat' s+'timed'] ['meta' (meta 'x')] ['kind' s+'once']]) ~)))
    ::  a preset whose args phrase no rule is refused (a weekday it cannot read)
    %+  expect-eq  !>(~)
    !>((parse-recur:core (obj ~[['kind' s+'weekly'] ['start_ms' (numb:enjs:format ms)] ['args' (obj ~[['days' a+~[s+'Monday']]])]])))
  ==
::
++  test-parse-event-reads
  =/  timed
    |=  zone=@t
    %+  parse-event:core
      %-  obj
      :~  ['cat' s+'timed']  ['meta' (meta 'x')]  ['kind' s+'once']  ['zone' s+zone]
          ['start_ms' (numb:enjs:format ms)]  ['fin' s+'dur']  ['dur_min' (numb:enjs:format 30)]
      ==
    `'Europe/Berlin'
  ::  ~ when the poke was refused, else the zone it stored
  =/  z  |=(e=(unit event:cal) ^-((unit (unit @t)) ?.(?=([~ %timed *] e) ~ `zone.u.e)))
  ;:  weld
    (expect-eq !>(``'America/New_York') !>((z (timed 'America/New_York'))))
    ::  no zone, or one pytz does not know: the calendar's
    (expect-eq !>(``'Europe/Berlin') !>((z (timed ''))))
    (expect-eq !>(``'Europe/Berlin') !>((z (timed 'Mars/Olympus'))))
    (expect-eq !>([~ ~]) !>((z (timed 'none'))))
    ::  a date is month and day
    %+  expect-eq  !>(`[%date 3 14 (malt ~[['name' s+'pi']])])
    !>((parse-event:core (obj ~[['cat' s+'date'] ['meta' (meta 'pi')] ['month' (numb:enjs:format 3)] ['day' (numb:enjs:format 14)]]) ~))
  ==
::
++  test-parse-event-count-and-preset
  ::  a weekly preset from an older client becomes the rrule it phrases,
  ::  and count 3 is the bound that holds three occurrences
  =/  e
    %+  parse-event:core
      %-  obj
      :~  ['cat' s+'allday']  ['meta' (meta 'x')]  ['kind' s+'weekly']
          ['args' (obj ~[['days' a+~[s+'mon']]])]  ['start_ms' (numb:enjs:format ms)]
          ['span_days' (numb:enjs:format 1)]  ['count' (numb:enjs:format 3)]
      ==
    ~
  ?>  ?=([~ %allday *] e)
  ;:  weld
    (expect-eq !>(%rrule) !>(name.kind.recur.u.e))
    (expect-eq !>(`3) !>(dom.bound.u.e))
  ==
::
::  ==  where an edit lands
::
++  test-put-ev-in
  =/  c  (cals ~[[%a ~[(ent 'one' 'u1')]] [%b ~]])
  =/  moved  (put-ev-in:core c `%b '' 'u1' (ev 'moved'))
  =/  both  (cals ~[[%a ~[(ent 'one' 'u1')]] [%b ~[(ent 'theirs' 'u1')]]])
  ;:  weld
    ::  a move: out of a, into b
    (expect-eq !>(~) !>((names moved %a)))
    (expect-eq !>(~['u1']) !>((names moved %b)))
    ::  a move onto a UID b already holds changes nothing
    (expect-eq !>(both) !>((put-ev-in:core both `%b 'a' 'u1' (ev 'over'))))
    ::  an unknown target: it stays where it lives
    (expect-eq !>(~['u1']) !>((names (put-ev-in:core c `%nope '' 'u1' (ev 'x')) %a)))
    ::  a new id with no target goes to %default
    (expect-eq !>(~['u9']) !>((names (put-ev-in:core c ~ '' 'u9' (ev 'new')) %default)))
  ==
++  test-store-json-home
  ::  each row of the store's JSON names the calendar its copy is in; a
  ::  uid two calendars hold is one row, its name and home from one copy
  =/  c  (cals ~[[%a ~[(ent 'in a' 'u1') (ent 'solo' 'u2')]] [%b ~[(ent 'in b' 'u1')]]])
  =/  j=json  (calendar-json:cal c)
  ?>  ?=([%o *] j)
  =/  evs=json  (~(got by p.j) 'events')
  ?>  ?=([%a *] evs)
  =/  rows=(list [uid=@t home=@t name=@t])
    %+  turn  p.evs
    |=  r=json
    ?>  ?=([%o *] r)
    [(gs:core r 'uid') (gs:core r 'home') (gs:core (~(got by p.r) 'meta') 'name')]
  =/  m=(map @t [home=@t name=@t])  (malt rows)
  =/  one=[home=@t name=@t]  (~(got by m) 'u1')
  ;:  weld
    (expect-eq !>(2) !>((lent rows)))
    (expect-eq !>(`['a' 'solo']) !>((~(get by m) 'u2')))
    (expect !>(|(=('a' home.one) =('b' home.one))))
    (expect-eq !>(?:(=('a' home.one) 'in a' 'in b')) !>(name.one))
  ==
::
++  test-locate-and-keys
  =/  c  (cals ~[[%a ~[(ent 'in a' 'u')]] [%b ~[(ent 'in b' 'u')]]])
  ;:  weld
    (expect-eq !>(`%b) !>((bind (locate:core c %b 'u') head)))
    (expect-eq !>(`%a) !>((bind (locate:core c %a 'u') head)))
    (expect !>(?=(^ (locate:core c '' 'u'))))
    (expect-eq !>(~) !>((locate:core c %a 'nobody')))
    ::  the same UID in two calendars is two keys
    (expect-eq !>(2) !>(~(wyt by (keyed:core c))))
    (expect-eq !>([%cal 'uid']) !>((unkey:core 'cal/uid')))
    (expect-eq !>([%cal 'a/b']) !>((unkey:core 'cal/a/b')))
    (expect-eq !>(['' 'plain']) !>((unkey:core 'plain')))
  ==
::
::  ==  sharing
::
++  test-share-base-ok
  =/  writes=json  (obj ~[['c' (obj ~[['u' (obj ~[['~zod' s+'H1']])]])]])
  =/  cur  |=(t=@t `(unit @t)``t)
  ;:  weld
    ::  no base: a new object, or a peer on older code
    (expect !>((share-base-ok:core writes %c 'u' ~zod '' (cur 'H9'))))
    ::  the host still has the version the peer pulled
    (expect !>((share-base-ok:core writes %c 'u' ~zod 'H0' (cur 'H0'))))
    ::  the host has what this peer's own last write left
    (expect !>((share-base-ok:core writes %c 'u' ~zod 'H0' (cur 'H1'))))
    ::  an edit since, by the host or another peer: refused
    (expect !>(!(share-base-ok:core writes %c 'u' ~zod 'H0' (cur 'H2'))))
    (expect !>(!(share-base-ok:core writes %c 'u' ~bus 'H0' (cur 'H1'))))
    ::  deleted on the host since the pull: refused
    (expect !>(!(share-base-ok:core writes %c 'u' ~zod 'H0' ~)))
    (expect !>((has-objects:core (obj ~[['objects' (obj ~)]]))))
    (expect !>(!(has-objects:core (obj ~))))
    (expect !>(!(has-objects:core (obj ~[['objects' a+~]]))))
  ==
::
::  ==  what a sync pass pushes
::
++  test-changes-since
  =/  k=cal:cal  (roll `(list entry:cal)`~[(ent 'one' 'u1') (ent 'two' 'u2')] |=([e=entry:cal k=_fresh-cal:cal] (put-entry:cal k e)))
  =.  k  (del-entry:cal k 'u1')
  ::  an override child of u2: its change is its parent's
  =.  k  (put-entry:cal k [(ev 'kid') 'u2#r' '' 0 ~ ~[['X-GRUBBERY-PARENT' 'u2']]])
  =/  all  (sort (changes-since:core k 0 ~) aor)
  =/  rows  (since-log:core k 0)
  =/  u2-rows=(set [@t @ud])  (~(gas in *(set [@t @ud])) (murn rows |=([key=@ud val=logent:cal] ?.(=('u2' uid.val) ~ `[uid.val key]))))
  ;:  weld
    (expect-eq !>(~[['u1' %del] ['u2' %put]]) !>(all))
    ::  past the watermark only
    (expect-eq !>(~) !>((changes-since:core k seq.k ~)))
    ::  a pass's own writes (suppressed) are not pushed back
    (expect-eq !>(~[['u1' %del]]) !>((changes-since:core k 0 u2-rows)))
    (expect-eq !>((sy ~['u1' 'u2' 'u2#r'])) !>((pending-uids:core k 0 ~)))
    (expect-eq !>((sy ~['u1' 'u2#r'])) !>((pending-uids:core k 0 u2-rows)))
  ==
::
++  test-child-row
  =/  k=cal:cal  (put-entry:cal fresh-cal:cal (ent 'p' 'p'))
  ;:  weld
    ::  a deleted child, named <parent>#<recurrence-id>, whose parent is here
    (expect !>((child-row:core k 'p#20261102' ~)))
    ::  or went in the same rows
    (expect !>((child-row:core fresh-cal:cal 'q#1' (sy ~['q']))))
    ::  a real UID with a # and no such parent is an object of its own
    (expect !>(!(child-row:core k 'a#b' ~)))
  ==
::
++  test-suppressed-round-trip
  =/  sup=(set [@t @ud])  (sy ~[['a' 3] ['b' 7] ['c' 9]])
  =/  row=json  (obj ~[['suppressed' (suppress-json:core sup 3)]])
  ;:  weld
    ::  rows at or under the watermark are pruned; the rest read back
    (expect-eq !>((sy ~[['b' 7] ['c' 9]])) !>((suppressed:core row)))
    (expect-eq !>(~) !>((suppressed:core (obj ~[['suppressed' s+'junk']]))))
  ==
::
++  test-wrote-between
  =/  k=cal:cal  (roll `(list entry:cal)`~[(ent 'a' 'a') (ent 'b' 'b') (ent 'c' 'c')] |=([e=entry:cal k=_fresh-cal:cal] (put-entry:cal k e)))
  =/  keys  (turn (since-log:core k 0) head)
  ?>  ?=([@ @ @ ~] keys)
  (expect-eq !>((sy ~[['b' i.t.keys] ['c' i.t.t.keys]])) !>((wrote-between:core k i.keys i.t.t.keys)))
::
++  test-google-stop
  =/  err  |=(r=@t (obj ~[['error' (obj ~[['errors' a+~[(obj ~[['reason' s+r]])]]])]]))
  ;:  weld
    (expect !>((google-stop:core 0 ~)))
    (expect !>((google-stop:core 500 ~)))
    (expect !>((google-stop:core 503 ~)))
    (expect !>((google-stop:core 429 ~)))
    (expect !>((google-stop:core 401 ~)))
    (expect !>((google-stop:core 403 (err 'rateLimitExceeded'))))
    (expect !>(!(google-stop:core 403 (err 'forbiddenForNonOrganizer'))))
    (expect !>(!(google-stop:core 404 ~)))
    (expect !>(!(google-stop:core 412 ~)))
  ==
::
::  ==  CalDAV paths
::
++  test-dav-paths
  ;:  weld
    (expect-eq !>([%principal ~]) !>((dav-resolve:core ~)))
    (expect-eq !>([%principal ~]) !>((dav-resolve:core `path`~[''])))
    (expect-eq !>([%home ~]) !>((dav-resolve:core /cal)))
    (expect-eq !>([%calendar %work]) !>((dav-resolve:core /cal/work)))
    (expect-eq !>([%object %work 'a@b']) !>((dav-resolve:core `path`~[%cal %work 'a@b.ics'])))
    (expect-eq !>([%object %work 'x']) !>((dav-resolve:core /cal/work/x)))
    (expect-eq !>([%none ~]) !>((dav-resolve:core /cal/work/a/b)))
    (expect-eq !>([%none ~]) !>((dav-resolve:core /elsewhere)))
    ::  hrefs from a request body: percent-decoded, absolute or not
    (expect-eq !>([%object %work 'a@b']) !>((dav-href-res:core "/apps/calendar/dav/cal/work/a%40b.ics")))
    (expect-eq !>([%home ~]) !>((dav-href-res:core "https://ship.example/apps/calendar/dav/cal/")))
    (expect-eq !>([%none ~]) !>((dav-href-res:core "/apps/other/dav/cal/")))
    (expect-eq !>('abc') !>((dav-unquote:core '"abc"')))
    (expect-eq !>('abc') !>((dav-unquote:core 'W/"abc"')))
  ==
::
++  test-cross-site
  =/  req  |=(h=(list [@t @t]) =/(r *inbound-request:eyre r(header-list.request h)))
  ;:  weld
    (expect !>((cross-site:core (req ~[['sec-fetch-site' 'cross-site']]))))
    (expect !>((cross-site:core (req ~[['sec-fetch-site' 'same-site']]))))
    (expect !>(!(cross-site:core (req ~[['sec-fetch-site' 'same-origin']]))))
    (expect !>(!(cross-site:core (req ~))))
  ==
::
::  ==  feeds
::
++  test-apply-feeds
  =/  fe
    |=  [n=@t feed=@t]
    ^-  event:cal
    [%timed [[/lib/rules %once] ~ at] ~ [%dur ~h1] [~ ~] (malt ~[['name' s+n] ['feed' s+feed]])]
  =/  c  %-  cals
    :~  :-  %default
        :~  [(fe 'a gone' 'a') 'fa1' '' 0 ~ ~]  [(fe 'a kept' 'a') 'fa2' '' 0 ~ ~]
            [(fe 'b' 'b') 'fb1' '' 0 ~ ~]  (ent 'mine' 'm1')
    ==  ==
  ::  feed a answered holding fa2 (out of the window, so seen but not got)
  ::  and a new fa3; feed b did not answer
  =/  res=feed-sync:core  [(malt ~[[%fa3 (fe 'a new' 'a')]]) (sy ~[%fa2 %fa3]) (sy ~['a']) 0]
  (expect-eq !>(~['fa2' 'fa3' 'fb1' 'm1']) !>((names ((apply-feeds:core res) c) %default)))
::
::  ==  CalDAV auth, verbs, XML
::
++  basic  |=(t=@t ^-(@t (cat 3 'Basic ' (en:base64:mimes:html (as-octs:mimes:html t)))))
++  req
  |=  [m=@t h=(list [@t @t])]
  ^-  inbound-request:eyre
  ::  the bunt's authenticated is %.y (a loobean bunts to yes): a
  ::  request from outside is %.n
  =/  r  *inbound-request:eyre
  r(authenticated |, method.request `method:http`;;(method:http m), header-list.request h)
::
++  test-dav-authed
  =/  clients=json  [%a ~[(obj ~[['salt' s+'s1'] ['hash' s+(dav-hash:core 's1' 'pw')]])]]
  =/  au  |=(h=(list [@t @t]) (dav-authed:core (req 'GET' h) clients))
  ;:  weld
    ::  the owner's cookie
    (expect !>((dav-authed:core =/(r (req 'GET' ~) r(authenticated &)) clients)))
    ::  a minted password, whatever the user name
    (expect !>((au ~[['authorization' (basic 'phone:pw')]])))
    (expect !>((au ~[['authorization' (basic ':pw')]])))
    (expect !>((au ~[['authorization' (cat 3 'basic ' (en:base64:mimes:html (as-octs:mimes:html 'x:pw')))]])))
    ::  and nothing else
    (expect !>(!(au ~)))
    (expect !>(!(au ~[['authorization' (basic 'phone:wrong')]])))
    (expect !>(!(au ~[['authorization' (basic 'phone:')]])))
    (expect !>(!(au ~[['authorization' (basic 'no-colon')]])))
    (expect !>(!(au ~[['authorization' 'Bearer pw']])))
    (expect !>(!(au ~[['authorization' 'Basic']])))
    (expect !>(!(au ~[['authorization' 'Basic !!!notbase64']])))
    (expect !>(!(dav-authed:core (req 'GET' ~[['authorization' (basic 'u:pw')]]) [%a ~])))
  ==
::
++  test-dav-verb-and-password
  =/  pw=tape  (dav-password:core 0v1a.2b3c4.d5e6f.g7h8i.j9k0l)
  ;:  weld
    (expect-eq !>('GET') !>((dav-verb:core (req 'GET' ~))))
    (expect-eq !>('POST') !>((dav-verb:core (req 'POST' ~))))
    ::  a proxy's override, upper-cased; only on a POST
    (expect-eq !>('PROPFIND') !>((dav-verb:core (req 'POST' ~[['x-http-method-override' 'propfind']]))))
    (expect-eq !>('PUT') !>((dav-verb:core (req 'PUT' ~[['x-http-method-override' 'DELETE']]))))
    ::  a password is 20-24 characters, never a dot
    (expect !>(&((gte (lent pw) 20) (lte (lent pw) 24))))
    (expect !>(?=(~ (find "." pw))))
    (expect-eq !>(pw) !>((dav-password:core 0v1a.2b3c4.d5e6f.g7h8i.j9k0l)))
  ==
::
++  test-dav-props
  =/  c  (cals ~[[%work ~[(ent 'one' 'u1')]]])
  =/  names  |=(l=(list [n=@tas *]) (turn l head))
  ;:  weld
    (expect-eq !>(~) !>((dav-props-for:core ~zod c [%none ~])))
    (expect-eq !>(6) !>((lent (dav-props-for:core ~zod c [%principal ~]))))
    (expect-eq !>(3) !>((lent (dav-props-for:core ~zod c [%home ~]))))
    (expect-eq !>(~) !>((dav-props-for:core ~zod c [%calendar %nope])))
    (expect !>(?=(^ (find ~[%'sync-token'] (names (dav-props-for:core ~zod c [%calendar %work]))))))
    (expect-eq !>(~) !>((dav-props-for:core ~zod c [%object %work 'nobody'])))
    (expect-eq !>(~[%resourcetype %getetag %getcontenttype]) !>((names (dav-props-for:core ~zod c [%object %work 'u1']))))
    ::  asked props: found, and the ones it lacks named as missing
    %+  expect-eq
      !>((response:dav "/x/" (turn (skim (dav-props-for:core ~zod c [%home ~]) |=([n=@tas *] =(%displayname n))) tail) ~[%bogus]))
    !>((dav-response:core ~zod c [%home ~] "/x/" ~[%displayname %bogus]))
    %+  expect-eq
      !>((response:dav "/x/" (turn (dav-props-for:core ~zod c [%home ~]) tail) ~))
    !>((dav-response:core ~zod c [%home ~] "/x/" ~))
  ==
::
++  test-hrefs
  ;:  weld
    (expect-eq !>(`"/a/b.ics") !>((dav-href-path:core "https://ship.example/a/b.ics")))
    (expect-eq !>(`"/a/b.ics") !>((dav-href-path:core "HTTP://ship.example/a/b.ics")))
    (expect-eq !>(`"/") !>((dav-href-path:core "https://ship.example")))
    (expect-eq !>(`"/a b.ics") !>((dav-href-path:core "  /a b.ics \0a")))
    (expect-eq !>(~) !>((dav-href-path:core "/a\0db.ics")))
    (expect-eq !>(`"/a/b.ics") !>((response-href:core (response:dav "/a/b.ics" ~ ~))))
    (expect-eq !>(`"/x.ics") !>((response-href:core (response:dav "/x.ics" ~ ~))))
    (expect-eq !>(~) !>((response-href:core (response:dav "/a/" ~ ~))))
    (expect-eq !>(~) !>((response-href:core (response:dav "ics" ~ ~))))
    (expect-eq !>("a/") !>((with-slash:core "a")))
    (expect-eq !>("a/") !>((with-slash:core "a/")))
    (expect-eq !>("/") !>((with-slash:core "")))
    (expect-eq !>([%object %w '']) !>((dav-resolve:core `path`~[%cal %w '.ics'])))
    (expect-eq !>([%object %w 'ics']) !>((dav-resolve:core `path`~[%cal %w 'ics'])))
  ==
::
::  ==  reminders
::
++  alarm-at
  |=  [als=(list alarm:cal) e=event:cal]
  ^-  (map eid:cal entry:cal)
  (malt ~[[%e [e 'e' '' 0 als ~]]])
++  ref  |=(idx=@ud ^-(ref:cal [%e idx [at (add at ~h1)]]))
++  pushes
  |=  [als=(list alarm:cal) from=@da now=@da]
  (alarm-pushes:core ~[(ref 2)] (alarm-at als (ev 'standup')) from now ~)
::
++  test-alarm-window
  =/  ten=(list alarm:cal)  ~[[[%rel ~m10] '']]
  ;:  weld
    ::  due at start - 10 min: in (from, now], so from is out and now is in
    %+  expect-eq  !>(~[['standup' 'in 10 min' 'cal-e-2-0']])
    !>((pushes ten (sub at ~m11) (sub at ~m10)))
    (expect-eq !>(~) !>((pushes ten (sub at ~m10) (sub at ~m9))))
    (expect-eq !>(~) !>((pushes ten (sub at ~m12) (sub at ~m11))))
    ::  its own text, when it has one
    %+  expect-eq  !>(~[['standup' 'bring notes' 'cal-e-2-0']])
    !>((pushes ~[[[%rel ~m10] 'bring notes']] (sub at ~m11) (sub at ~m10)))
    ::  the second alarm of an entry is -1
    %+  expect-eq  !>(~[['standup' 'starting now' 'cal-e-2-1']])
    !>((pushes ~[[[%rel ~m10] ''] [[%rel ~s0] '']] (sub at ~s1) at))
    ::  an alarm before the epoch of time fires nowhere
    (expect-eq !>(~) !>((pushes ~[[[%rel (add at ~d1)] '']] *@da at)))
  ==
::
++  test-alarm-offsets
  ;:  weld
    ::  after the start, from the start: it says how long ago
    %+  expect-eq  !>(~[['standup' 'started 5 min ago' 'cal-e-2-0']])
    !>((pushes ~[[[%off | & ~m5] '']] (add at ~m4) (add at ~m5)))
    ::  before the end: how soon it ends
    %+  expect-eq  !>(~[['standup' 'ends in 5 min' 'cal-e-2-0']])
    !>((pushes ~[[[%off & | ~m5] '']] (add at ~m54) (add at ~m55)))
    ::  after the end
    %+  expect-eq  !>(~[['standup' 'ended 5 min ago' 'cal-e-2-0']])
    !>((pushes ~[[[%off & & ~m5] '']] (add at ~m64) (add at ~m65)))
    ::  before the start
    (expect-eq !>(1) !>((lent (pushes ~[[[%off | | ~m5] '']] (sub at ~m6) (sub at ~m5)))))
    ::  an absolute alarm belongs to the entry: -a-
    %+  expect-eq  !>(~[['standup' 'reminder' 'cal-e-a-0']])
    !>((alarm-pushes:core ~ (alarm-at ~[[[%abs at] '']] (ev 'standup')) (sub at ~s1) at ~))
    (expect-eq !>(~) !>((alarm-pushes:core ~ (alarm-at ~[[[%abs at] '']] (ev 'standup')) at (add at ~s1) ~)))
  ==
::
++  test-alarm-task-and-lead
  =/  task=event:cal  [%todo `(add at ~h3) ~ (malt ~[['name' s+'file taxes']])]
  ;:  weld
    ::  a task's alarm counts from its due moment, not its day
    %+  expect-eq  !>(~[['file taxes' 'in 60 min' 'cal-e-2-0']])
    !>((alarm-pushes:core ~[(ref 2)] (alarm-at ~[[[%rel ~h1] '']] task) (add at ~m119) (add at ~h2) ~))
    ::  leads: one per due timed occurrence
    %+  expect-eq  !>(~[['standup' 'in 5 min' 'cal-e-2']])
    !>((lead-pushes:core ~[(ref 2)] (malt ~[[%e (ev 'standup')]]) (sub at ~m5)))
    %+  expect-eq  !>(~[['standup' 'starting now' 'cal-e-2']])
    !>((lead-pushes:core ~[(ref 2)] (malt ~[[%e (ev 'standup')]]) at))
    (expect-eq !>(~) !>((lead-pushes:core ~[(ref 2)] (malt ~[[%e task]]) at)))
    (expect-eq !>(~) !>((lead-pushes:core ~[(ref 2)] ~ at)))
  ==
::
::  ==  the rest of the helpers
::
++  test-group-name
  ;:  weld
    (expect-eq !>('cal-work-edit') !>((group-name:core %work 'edit')))
    ::  a-z 0-9 - kept, at both ends of each range; the rest become -
    (expect-eq !>('cal-az09-------read') !>((group-name:core 'az09-AZ_.~' 'read')))
  ==
::
::  the /calendar/ groups come from shares.json alone: the read group
::  has every ship, the edit group only the editors, with the poke road
::  to the calendar; roads are relative to our root
++  test-cal-groups
  =/  shares=json
    %-  obj
    :~  ['work' (obj ~[['~zod' s+'read'] ['~nec' s+'edit'] ['nobody' s+'read']])]
        ['home.b' (obj ~[['~bus' s+'read']])]
        ['empty' (obj ~)]
    ==
  =/  peek-of
    |=  id=@t
    ^-  json
    a+~[s+(crip "/shares/{(trip id)}.json") s+(crip "/shares/{(trip id)}/")]
  =/  grp
    |=  [who=(list @t) poke=(list json) id=@t]
    ^-  json
    %-  obj
    :~  ['members' a+(turn who |=(s=@t s+s))]
        ['make' a+~]
        ['poke' a+poke]
        ['peek' (peek-of id)]
    ==
  =/  want=json
    %-  obj
    :~  ['cal-work-read' (grp ~['~nec' '~zod'] ~ 'work')]
        ['cal-work-edit' (grp ~['~nec'] ~[s+'/calendar.calendar'] 'work')]
        ['cal-home-b-read' (grp ~['~bus'] ~ 'home.b')]
    ==
  ;:  weld
    (expect-eq !>(want) !>((cal-groups:core shares)))
    ::  nothing shared: no groups
    (expect-eq !>(`json`[%o ~]) !>((cal-groups:core [%o ~])))
    (expect-eq !>(`json`[%o ~]) !>((cal-groups:core ~)))
  ==
::
::  each writer of groups.json puts only its own key: /public and any
::  other key stand when /calendar/ is laid, and the other way round
++  test-put-groups
  =/  pub=json
    (obj ~[['make' a+~] ['poke' a+~[s+'/shares.sig']] ['peek' a+~]])
  =/  other=json  (obj ~[['peek' a+~[s+'/x.json']]])
  =/  shares=json  (obj ~[['work' (obj ~[['~zod' s+'read']])]])
  =/  cur=json  (obj ~[['/public' pub] ['/other' other]])
  =/  got=json  (put-cal-groups:core cur shares)
  =/  only=json  (obj ~[['/calendar/' (cal-groups:core shares)]])
  ;:  weld
    (expect-eq !>((obj ~[['/public' pub] ['/other' other] ['/calendar/' (cal-groups:core shares)]])) !>(got))
    ::  laid again, nothing changes, so nothing is written
    (expect-eq !>(got) !>((put-cal-groups:core got shares)))
    (expect-eq !>(got) !>((put-inbox-road:core got)))
    ::  the last share gone, the key stays, empty
    (expect-eq !>((obj ~[['/public' pub] ['/other' other] ['/calendar/' [%o ~]]])) !>((put-cal-groups:core got [%o ~])))
    ::  /public laid on a file with only /calendar/ keeps it
    (expect-eq !>((obj ~[['/calendar/' (cal-groups:core shares)] ['/public' pub]])) !>((put-inbox-road:core only)))
    ::  a file that is not an object starts over
    (expect-eq !>((obj ~[['/public' pub]])) !>((put-inbox-road:core s+'junk')))
  ==
::
++  test-read-only-and-kinds
  =/  sh
    |=  r=(unit @t)
    =/  c  (cals ~[[%s ~]])
    =/  k  (~(got by cals.c) %s)
    c(cals (~(put by cals.c) %s k(props [name.props.k color.props.k %ship r])))
  ;:  weld
    (expect !>((ship-read-only:core (sh `'~zod/cal#read') %s)))
    (expect !>(!(ship-read-only:core (sh `'~zod/cal#edit') %s)))
    (expect !>(!(ship-read-only:core (sh ~) %s)))
    (expect !>(!(ship-read-only:core (sh `'~zod/cal') %s)))
    (expect !>(!(ship-read-only:core (cals ~[[%s ~]]) %s)))
    (expect !>(!(ship-read-only:core (cals ~) %nope)))
    (expect !>((kind-is:core (sh ~) %s %ship)))
    (expect !>(!(kind-is:core (sh ~) %s %local)))
    (expect !>(!(kind-is:core (sh ~) %nope %ship)))
    (expect-eq !>(`%work) !>((cal-arg:core (obj ~[['cal' s+'work']]))))
    (expect-eq !>(~) !>((cal-arg:core (obj ~[['cal' s+'']]))))
    (expect-eq !>(~) !>((cal-arg:core (obj ~))))
  ==
::
++  test-props-in-and-out
  =/  e  `entry:cal`[(ev 'x') 'u' '' 0 ~ ~[['X-GOOGLE-ID' 'g'] ['X-GOOGLE-ETAG' '"1"'] ['LOCATION' 'here']]]
  ;:  weld
    ::  a moved entry leaves its old calendar's Google ids behind
    (expect-eq !>(~[['LOCATION' 'here']]) !>(props:(unhome:core e)))
    ::  a file's Google ids are dropped; the caller's own props win
    %+  expect-eq  !>(~[['X-GOOGLE-ID' 'mine'] ['LOCATION' 'here']])
    !>((with-extra:core ~[['X-GOOGLE-ID' 'theirs'] ['X-GOOGLE-UPDATED' 't'] ['LOCATION' 'here']] ~[['X-GOOGLE-ID' 'mine']]))
    %+  expect-eq  !>(~[['CATEGORIES' 'b'] ['LOCATION' 'here']])
    !>((with-extra:core ~[['CATEGORIES' 'a'] ['LOCATION' 'here']] ~[['CATEGORIES' 'b']]))
    (expect !>((cancelled:core e(props ~[['STATUS' 'CANCELLED']]))))
    (expect !>(!(cancelled:core e(props ~[['STATUS' 'CONFIRMED']]))))
    (expect !>(!(cancelled:core e)))
  ==
::
++  test-alias-object
  =/  ves  (events:ics 'BEGIN:VCALENDAR\0d\0aBEGIN:VEVENT\0d\0aUID:real\0d\0aSUMMARY:x\0d\0aDTSTART:20261102T100000Z\0d\0aEND:VEVENT\0d\0aEND:VCALENDAR\0d\0a')
  =/  al  (alias-object:core ves 'client-name')
  ;:  weld
    ::  kept under the client's name, its own UID aside
    (expect-eq !>(~['client-name']) !>((turn ves.al |=(v=vevent:ics uid.v))))
    (expect-eq !>(~[['X-GRUBBERY-UID' 'real']]) !>(extra.al))
    ::  under its own UID, or with none: as it is
    (expect-eq !>([ves ~]) !>((alias-object:core ves 'real')))
    (expect-eq !>([~ ~]) !>((alias-object:core ~ 'x')))
  ==
::
++  test-move-takes-its-overrides
  =/  kid  `entry:cal`[(ev 'moved instance') 'p#r' '' 0 ~ ~[['X-GRUBBERY-PARENT' 'p'] ['X-GOOGLE-ID' 'g']]]
  =/  c  (cals ~[[%a ~[(ent 'parent' 'p') kid]] [%b ~]])
  =/  moved  (put-ev-in:core c `%b '' 'p' (ev 'parent'))
  ;:  weld
    (expect-eq !>(~['p' 'p#r']) !>((names moved %b)))
    (expect-eq !>(~) !>((names moved %a)))
    ::  and the child leaves its Google id behind too
    (expect-eq !>(~[['X-GRUBBERY-PARENT' 'p']]) !>(props:(~(got by entries:(~(got by cals.moved) %b)) 'p#r')))
  ==
::
++  test-migrate-kinds
  ::  the v18 incident: a v17 event with a day it cannot read ("Monday")
  ::  stays as it was, and the rest of the calendar still converts
  =/  preset
    |=  days=(list @t)
    ^-  event:cal
    [%timed [[/lib/rules %weekly] (malt ~[['days' a+(turn days |=(d=@t s+d))]]) at] ~ [%dur ~h1] [~ ~] ~]
  =/  todo=event:cal  [%todo ~ ~ ~]
  =/  c  (cals ~[[%a ~[[(preset ~['mon']) 'good' '' 0 ~ ~] [(preset ~['Monday']) 'bad' '' 0 ~ ~] [todo 't' '' 0 ~ ~]]]])
  =/  m  (migrate-kinds:core c)
  =/  kind-of  |=(u=@t =/(e event:(~(got by entries:(~(got by cals.m) %a)) u) ?.(?=(%timed -.e) %none name.kind.recur.e)))
  ;:  weld
    (expect-eq !>(%rrule) !>((kind-of 'good')))
    (expect-eq !>(%weekly) !>((kind-of 'bad')))
    (expect-eq !>(%none) !>((kind-of 't')))
    ::  and a second pass changes nothing
    (expect-eq !>(m) !>((migrate-kinds:core m)))
  ==
::
++  test-rows-of-and-feeds-window
  =/  k=cal:cal  (roll `(list entry:cal)`~[(ent 'a' 'a') (ent 'b' 'b')] |=([e=entry:cal k=_fresh-cal:cal] (put-entry:cal k e)))
  =/  one  |=(t=@t (snag 0 (events:ics (crip "BEGIN:VCALENDAR\0d\0aBEGIN:VEVENT\0d\0aUID:f\0d\0aSUMMARY:f\0d\0aDTSTART:{(trip t)}\0d\0aEND:VEVENT\0d\0aEND:VCALENDAR\0d\0a"))))
  ;:  weld
    (expect-eq !>(~['a']) !>((turn ~(tap in (rows-of:core k 0 (sy ~['a']))) head)))
    (expect-eq !>(~) !>((rows-of:core k 0 ~)))
    ::  a feed event exactly at either end of the window is in
    (expect !>(?=(^ (ics-event:core (one '20261102T100000Z') 'f' at (add at ~d1) ~))))
    (expect !>(?=(^ (ics-event:core (one '20261103T100000Z') 'f' at (add at ~d1) ~))))
    (expect !>(?=(~ (ics-event:core (one '20261103T100001Z') 'f' at (add at ~d1) ~))))
    (expect !>(?=(~ (ics-event:core (one '20261102T095959Z') 'f' at (add at ~d1) ~))))
  ==
::
++  test-dav-report-namespaces
  ::  sync-collection is DAV's; calendar-query and -multiget are CalDAV's
  =/  c  (cals ~[[%work ~]])
  =/  xml=tape
    %-  zing
    %+  turn  (dav-props-for:core ~zod c [%calendar %work])
    |=([n=@tas p=manx] ?.(=(%'supported-report-set' n) ~ (en-xml:html p)))
  ;:  weld
    (expect !>(?=(^ (find "<D:sync-collection" xml))))
    (expect !>(?=(^ (find "<C:calendar-query" xml))))
    (expect !>(?=(^ (find "<C:calendar-multiget" xml))))
    (expect !>(?=(~ (find "<C:sync-collection" xml))))
  ==
::
++  test-dav-content-type
  =/  task=entry:cal  [[%todo ~ ~ (malt ~[['name' s+'t']])] 't' '' 0 ~ ~]
  =/  c  (cals ~[[%work ~[(ent 'e' 'e') task]]])
  =/  ct
    |=  u=@t
    ^-  tape
    %-  zing
    %+  turn  (dav-props-for:core ~zod c [%object %work u])
    |=([n=@tas p=manx] ?.(=(%getcontenttype n) ~ (en-xml:html p)))
  ;:  weld
    (expect !>(?=(^ (find "component=VEVENT" (ct 'e')))))
    (expect !>(?=(^ (find "component=VTODO" (ct 't')))))
  ==
::
++  test-parse-event-fin
  =/  e
    %+  parse-event:core
      %-  obj
      :~  ['cat' s+'timed']  ['meta' (meta 'x')]  ['kind' s+'once']
          ['start_ms' (numb:enjs:format ms)]  ['fin' s+'to']
          ['end_ms' (numb:enjs:format (da-to-ms:cal (add at ~h2)))]
      ==
    ~
  =/  d
    %+  parse-event:core
      %-  obj
      :~  ['cat' s+'timed']  ['meta' (meta 'x')]  ['kind' s+'once']
          ['start_ms' (numb:enjs:format ms)]  ['dur_min' (numb:enjs:format 45)]
      ==
    ~
  ;:  weld
    (expect-eq !>(`[%to (add at ~h2)]) !>(?.(?=([~ %timed *] e) ~ `fin.u.e)))
    (expect-eq !>(`[%dur ~m45]) !>(?.(?=([~ %timed *] d) ~ `fin.u.d)))
  ==
::
++  test-alarm-all-day-is-local
  ::  an all-day occurrence's alarm counts from midnight where the
  ::  calendar is (05:00 UTC in New York in November), not from UTC midnight
  =/  day=event:cal  [%allday [[/lib/rules %once] ~ ~2026.11.3] 1 [~ ~] (malt ~[['name' s+'trip']])]
  =/  r=ref:cal  [%e 0 [~2026.11.3 ~2026.11.4]]
  =/  ens  (malt ~[[%e [day 'e' '' 0 ~[[[%rel ~h1] '']] ~]]])
  =/  ny  `(unit @t)``'America/New_York'
  ;:  weld
    (expect-eq !>(1) !>((lent (alarm-pushes:core ~[r] ens ~2026.11.3..03.59.59 ~2026.11.3..04.00.00 ny))))
    (expect-eq !>(0) !>((lent (alarm-pushes:core ~[r] ens ~2026.11.2..22.59.59 ~2026.11.2..23.00.00 ny))))
    ::  with no zone, UTC midnight
    (expect-eq !>(1) !>((lent (alarm-pushes:core ~[r] ens ~2026.11.2..22.59.59 ~2026.11.2..23.00.00 ~))))
  ==
::
++  test-new-id-ok
  =/  c  (cals ~[[%a ~[(ent 'held' 'taken@test')]]])
  ;:  weld
    (expect !>((new-id-ok:core c 'mine-1@orrery')))
    ::  a space is text; the control characters below it are not
    (expect !>((new-id-ok:core c 'a b')))
    (expect !>(!(new-id-ok:core c (crip ~['a' `@t`31]))))
    (expect !>((new-id-ok:core c (crip (reap 255 'x')))))
    (expect !>(!(new-id-ok:core c (crip (reap 256 'x')))))
    (expect !>(!(new-id-ok:core c '')))
    (expect !>(!(new-id-ok:core c 'taken@test')))
    (expect !>(!(new-id-ok:core c 'a/b')))
    (expect !>(!(new-id-ok:core c 'a#b')))
    (expect !>(!(new-id-ok:core c 'a\0ab')))
    (expect !>(!(new-id-ok:core c (crip ~['a' `@t`127]))))
  ==
::
::  ==  alarms over JSON (the Talon contract): read out by kind, written
::  back, refused in words, and firing when they should
::
++  al-before  ^-(alarm:cal [[%rel ~m15] ''])
++  al-at      ^-(alarm:cal [[%abs at] 'email'])
++  al-after   ^-(alarm:cal [[%off | & ~m10] ''])
++  al-end     ^-(alarm:cal [[%off & | ~m5] 'before end'])
++  al-four    ^-((list alarm:cal) ~[al-before al-at al-after al-end])
++  al-poke    |=(l=(list json) ^-(json (obj ~[['action' s+'edit-event'] ['alarms' a+l]])))
++  test-alarm-json
  ;:  weld
    (expect-eq !>((obj ~[['desc' s+''] ['kind' s+'before'] ['s' (numb:enjs:format 900)]])) !>((alarm-json:cal al-before)))
    (expect-eq !>((obj ~[['desc' s+'email'] ['kind' s+'at'] ['at_ms' (numb:enjs:format ms)]])) !>((alarm-json:cal al-at)))
    (expect-eq !>((obj ~[['desc' s+''] ['kind' s+'offset'] ['from' s+'start'] ['after' b+&] ['s' (numb:enjs:format 600)]])) !>((alarm-json:cal al-after)))
    (expect-eq !>((obj ~[['desc' s+'before end'] ['kind' s+'offset'] ['from' s+'end'] ['after' b+|] ['s' (numb:enjs:format 300)]])) !>((alarm-json:cal al-end)))
    ::  seconds stay whole, and finer than a minute
    (expect-eq !>((obj ~[['desc' s+''] ['kind' s+'before'] ['s' (numb:enjs:format 90)]])) !>((alarm-json:cal [[%rel ~s90] ''])))
    (expect-eq !>(`json`[%a ~]) !>((alarms-json:cal ~)))
  ==
++  test-parse-alarms
  ;:  weld
    ::  absent keeps; [] clears; a list is taken in order, and reads back
    ::  what alarm-json wrote
    (expect-eq !>(`alarms-arg:core`[%keep ~]) !>((parse-alarms:core (obj ~[['action' s+'edit-event']]))))
    (expect-eq !>(`alarms-arg:core`[%set ~]) !>((parse-alarms:core (al-poke ~))))
    (expect-eq !>(`alarms-arg:core`[%set al-four]) !>((parse-alarms:core (al-poke (turn al-four alarm-json:cal)))))
    ::  before the start, phrased as an offset, is a before
    (expect-eq !>(`alarms-arg:core`[%set ~[al-before]]) !>((parse-alarms:core (al-poke ~[(obj ~[['kind' s+'offset'] ['from' s+'start'] ['after' b+|] ['s' (numb:enjs:format 900)]])]))))
    ::  refused: an unknown kind, a negative s, at without at_ms, from that
    ::  is neither end, alarms that is not a list, an alarm that is not an object
    (expect !>(=(%bad -:(parse-alarms:core (al-poke ~[(obj ~[['kind' s+'snooze'] ['s' (numb:enjs:format 1)]])])))))
    (expect !>(=(%bad -:(parse-alarms:core (al-poke ~[(obj ~[['kind' s+'before'] ['s' n+'-5']])])))))
    (expect !>(=(%bad -:(parse-alarms:core (al-poke ~[(obj ~[['kind' s+'at']])])))))
    (expect !>(=(%bad -:(parse-alarms:core (al-poke ~[(obj ~[['kind' s+'offset'] ['from' s+'middle'] ['after' b+&] ['s' (numb:enjs:format 1)]])])))))
    (expect !>(=(%bad -:(parse-alarms:core (obj ~[['alarms' s+'none']])))))
    (expect !>(=(%bad -:(parse-alarms:core (al-poke ~[s+'x'])))))
    ::  one bad alarm refuses the list, the good ones with it
    (expect !>(=(%bad -:(parse-alarms:core (al-poke ~[(alarm-json:cal al-before) (obj ~[['kind' s+'never']])])))))
  ==
++  test-set-alarms
  =/  c  (cals ~[[%a ~[(ent 'e' 'e@test')]]])
  =/  e1  (~(got by entries:(~(got by cals.c) %a)) 'e@test')
  =/  c2  (set-alarms:core c %a 'e@test' ~[al-before])
  =/  e2  (~(got by entries:(~(got by cals.c2) %a)) 'e@test')
  =/  c3  (set-alarms:core c2 %a 'e@test' ~[al-before])
  =/  c4  (set-alarms:core c3 '' 'e@test' ~)
  =/  e4  (~(got by entries:(~(got by cals.c4) %a)) 'e@test')
  ;:  weld
    (expect-eq !>(~[al-before]) !>(alarms.e2))
    ::  a change moves the seq and the etag, so CalDAV clients refetch
    (expect !>((gth seq.e2 seq.e1)))
    (expect !>(!=(etag.e1 etag.e2)))
    ::  the same list again is no change at all
    (expect-eq !>(c2) !>(c3))
    ::  [] clears, the entry found by id alone
    (expect-eq !>(`(list alarm:cal)`~) !>(alarms.e4))
    (expect !>((gth seq.e4 seq.e2)))
    ::  an id that is nowhere changes nothing
    (expect-eq !>(c4) !>((set-alarms:core c4 %a 'nobody@test' ~[al-at])))
  ==
++  test-alarms-poked-in-fire
  ::  the four kinds on a timed 10:00-11:00 event, as a client would send
  ::  them, fire at 09:45, 10:00 (at is 10:00), 10:10 and 10:55
  =/  als=alarms-arg:core  (parse-alarms:core (al-poke (turn al-four alarm-json:cal)))
  ?>  ?=(%set -.als)
  =/  r=ref:cal  [%e 0 [at (add at ~h1)]]
  =/  ens  (malt ~[[%e [(ev 'meet') 'e' '' 0 l.als ~]]])
  =/  fires  |=([from=@da now=@da] (lent (alarm-pushes:core ~[r] ens from now ~)))
  ;:  weld
    (expect-eq !>(1) !>((fires ~2026.11.2..09.44.59 ~2026.11.2..09.45.00)))
    (expect-eq !>(1) !>((fires ~2026.11.2..09.59.59 ~2026.11.2..10.00.00)))
    (expect-eq !>(1) !>((fires ~2026.11.2..10.09.59 ~2026.11.2..10.10.00)))
    (expect-eq !>(1) !>((fires ~2026.11.2..10.54.59 ~2026.11.2..10.55.00)))
    (expect-eq !>(0) !>((fires ~2026.11.2..09.29.59 ~2026.11.2..09.30.00)))
    (expect-eq !>(4) !>((fires ~2026.11.2..09.00.00 ~2026.11.2..11.00.00)))
  ==
++  test-alarm-task-date-is-local
  ::  a task due on a date, no clock, has its alarms counted from midnight
  ::  where the calendar is (so "9:00 the day of" is 9:00 there); one due
  ::  at a moment keeps that moment
  =/  dated=event:cal  [%todo `~2026.11.3 ~ (malt ~[['name' s+'taxes']])]
  =/  r=ref:cal  [%e 0 [~2026.11.3 ~2026.11.3]]
  =/  ens  (malt ~[[%e [dated 'e' '' 0 ~[[[%off | & ~h9] '']] ~]]])
  =/  ny  `(unit @t)``'America/New_York'
  =/  timed=event:cal  [%todo `~2026.11.3..15.00.00 ~ (malt ~[['name' s+'call']])]
  =/  ens2  (malt ~[[%e [timed 'e' '' 0 ~[[[%rel ~h1] '']] ~]]])
  ;:  weld
    ::  9:00 in New York on Nov 3 is 14:00 UTC
    (expect-eq !>(1) !>((lent (alarm-pushes:core ~[r] ens ~2026.11.3..13.59.59 ~2026.11.3..14.00.00 ny))))
    (expect-eq !>(0) !>((lent (alarm-pushes:core ~[r] ens ~2026.11.3..08.59.59 ~2026.11.3..09.00.00 ny))))
    ::  with no zone, UTC midnight
    (expect-eq !>(1) !>((lent (alarm-pushes:core ~[r] ens ~2026.11.3..08.59.59 ~2026.11.3..09.00.00 ~))))
    ::  a due moment is not moved
    (expect-eq !>(1) !>((lent (alarm-pushes:core ~[r] ens2 ~2026.11.3..13.59.59 ~2026.11.3..14.00.00 ny))))
  ==
++  test-parse-priority
  =/  task=event:cal  [%todo ~ ~ (malt ~[['name' s+'t']])]
  ;:  weld
    (expect-eq !>(`priority-arg:core`[%keep ~]) !>((parse-priority:core (obj ~[['cat' s+'todo']]))))
    (expect-eq !>(`priority-arg:core`[%set 1]) !>((parse-priority:core (obj ~[['priority' (numb:enjs:format 1)]]))))
    (expect-eq !>(`priority-arg:core`[%set 0]) !>((parse-priority:core (obj ~[['priority' (numb:enjs:format 0)]]))))
    (expect-eq !>(`priority-arg:core`[%set 9]) !>((parse-priority:core (obj ~[['priority' (numb:enjs:format 9)]]))))
    (expect !>(=(%bad -:(parse-priority:core (obj ~[['priority' (numb:enjs:format 10)]])))))
    (expect !>(=(%bad -:(parse-priority:core (obj ~[['priority' n+'-1']])))))
    (expect !>(=(%bad -:(parse-priority:core (obj ~[['priority' s+'high']])))))
    ::  set-pri: a task's meta gains or loses the key; an event is left alone
    (expect-eq !>(3) !>((meta-priority:cal (meta-of:cal (set-pri:core task 3)))))
    (expect-eq !>(0) !>((meta-priority:cal (meta-of:cal (set-pri:core (set-pri:core task 3) 0)))))
    (expect-eq !>((ev 'e')) !>((set-pri:core (ev 'e') 3)))
    ::  what the model does not read is 0: a string, a 12
    (expect-eq !>(0) !>((meta-priority:cal (malt ~[['priority' s+'high']]))))
    (expect-eq !>(0) !>((meta-priority:cal (malt ~[['priority' (numb:enjs:format 12)]]))))
  ==
::
::  ==  outcomes (docs/logging.md): the refusals ring and the faults map
::
++  test-refusal-ring
  =/  one=json  (refusal-put:core *json at 'edit-event' 'e@test' '' 'unknown alarm kind snooze')
  =/  many=json
    =/  i=@ud  0
    =/  out=json  *json
    |-
    ?:  =(i 25)  out
    $(i +(i), out (refusal-put:core out (add at (mul i ~s1)) 'add-event' (scot %ud i) '' 'x'))
  =/  rows=(list json)  =/(r (~(get by ?>(?=([%o *] many) p.many)) 'refusals') ?>(?=([~ %a *] r) p.u.r))
  ;:  weld
    %+  expect-eq  !>((obj ~[['refusals' a+~[(obj ~[['at_ms' (numb:enjs:format ms)] ['action' s+'edit-event'] ['id' s+'e@test'] ['from' s+''] ['why' s+'unknown alarm kind snooze']])]]]))
    !>(one)
    ::  the ring holds the last twenty, newest last
    (expect-eq !>(20) !>((lent rows)))
    (expect-eq !>('5') !>((gs:core (snag 0 rows) 'id')))
    (expect-eq !>('24') !>((gs:core (snag 19 rows) 'id')))
  ==
++  test-faults
  =/  a  (fault-put:core *json at 'google-push/work' 'error' & 'stopped' 'reconnect')
  =/  b  (fault-put:core out.a (add at ~m5) 'google-push/work' 'error' & 'stopped' 'reconnect')
  =/  row=json  (~(got by (faults-of:core out.b)) 'google-push/work')
  ::  a fault nobody can act on is recorded and not said; said once it can be acted on
  =/  q  (fault-put:core *json at 'caldav-get/x' 'warning' | 'unreachable' 'wait')
  =/  r  (fault-put:core out.q (add at ~m5) 'caldav-get/x' 'error' & 'refused' 'check the password')
  =/  s  (fault-put:core out.r (add at ~m9) 'caldav-get/x' 'error' & 'refused' 'check the password')
  =/  c  (fault-clear:core out.b 'google-push/work')
  ::  a full map drops its stalest entry
  =/  full=json
    =/  i=@ud  0
    =/  out=json  *json
    |-
    ?:  =(i 51)  out
    $(i +(i), out out:(fault-put:core out (add at (mul i ~s1)) (scot %ud i) 'warning' | 'w' 'r'))
  ;:  weld
    ::  told when it begins, not while it stands; since kept, count up
    (expect !>(tell.a))
    (expect !>(!tell.b))
    (expect-eq !>(`(unit @ud)``ms) !>((gn:core row 'since_ms')))
    (expect-eq !>(`(unit @ud)``2) !>((gn:core row 'count')))
    (expect !>(!tell.q))
    (expect !>(tell.r))
    (expect !>(!tell.s))
    ::  cleared: gone, and it had been said
    (expect !>(&(said.c had.c)))
    (expect-eq !>(~) !>((faults-of:core out.c)))
    (expect !>(!had:(fault-clear:core out.c 'google-push/work')))
    (expect-eq !>(50) !>(~(wyt by (faults-of:core full))))
    (expect !>(!(~(has by (faults-of:core full)) '0')))
    (expect !>((~(has by (faults-of:core full)) '50')))
  ==
::
::  the cache kept up event by event is the cache built whole: after an
::  edit, a delete and an add, and again after the zone moves
++  test-refresh-cache-is-a-full-build
  =/  kf  |=(r=rail:tarball ^-((unit kind:rules:cal) ?:(=(%once name.r) `once ~)))
  =/  thru=@da  (add at ~d30)
  =/  c0=calendar:cal
    =/  k=cal:cal  fresh-cal:cal
    =.  k  (put-entry:cal k (ent 'a' 'a@t'))
    =.  k  (put-entry:cal k (ent 'b' 'b@t'))
    =.  k  (put-entry:cal k (ent 'c' 'c@t'))
    =/  base=calendar:cal  fresh-calendar:cal
    base(cals (~(put by *(map @ta cal:cal)) %default k))
  =/  r0  (refresh-cache:core *cache:cal *spans-index:core c0 kf thru)
  =/  moved=event:cal
    [%timed [[/lib/rules %once] ~ (add at ~d2)] ~ [%dur ~h1] [~ ~] (malt ~[['name' s+'b']])]
  =/  c1=calendar:cal
    =/  k=cal:cal  (~(got by cals.c0) %default)
    =.  k  (put-entry:cal k [moved 'b@t' '' 0 ~ ~])
    =.  k  (del-entry:cal k 'c@t')
    =.  k  (put-entry:cal k (ent 'd' 'd@t'))
    c0(cals (~(put by cals.c0) %default k))
  =/  r1  (refresh-cache:core -.r0 +.r0 c1 kf thru)
  =/  ix1=spans-index:core  +.r1
  =/  c2=calendar:cal  c1(zone `'Europe/Berlin')
  =/  r2  (refresh-cache:core -.r1 +.r1 c2 kf thru)
  ;:  weld
    (expect-eq !>((inflate-all:core c0 kf thru)) !>(-.r0))
    (expect-eq !>((inflate-all:core c1 kf thru)) !>(-.r1))
    (expect-eq !>(3) !>(~(wyt by rows.ix1)))
    (expect-eq !>((inflate-all:core c2 kf thru)) !>(-.r2))
  ==
::
::  ==  what other ships and the settings may name
::
++  test-key-ok
  ;:  weld
    (expect-eq !>(&) !>((key-ok:core 'abc@google.com')))
    (expect-eq !>(&) !>((key-ok:core 'https://example.com/e/1')))
    (expect-eq !>(|) !>((key-ok:core '')))
    (expect-eq !>(|) !>((key-ok:core 'victim#20260101')))
    (expect-eq !>(|) !>((key-ok:core 'a\0ab')))
    (expect-eq !>(|) !>((key-ok:core `@t`(fil 3 1.025 'a'))))
  ==
++  test-endpoint-ok
  ;:  weld
    (expect-eq !>(&) !>((endpoint-ok:core 'https://oauth2.googleapis.com/token')))
    (expect-eq !>(&) !>((endpoint-ok:core 'https://www.googleapis.com')))
    (expect-eq !>(&) !>((endpoint-ok:core 'https://accounts.google.com/o/oauth2/v2/auth')))
    (expect-eq !>(&) !>((endpoint-ok:core 'http://127.0.0.1:9123/token')))
    (expect-eq !>(&) !>((endpoint-ok:core 'http://localhost:9123')))
    (expect-eq !>(|) !>((endpoint-ok:core 'http://www.googleapis.com')))
    (expect-eq !>(|) !>((endpoint-ok:core 'https://www.googleapis.com.evil.example/x')))
    (expect-eq !>(|) !>((endpoint-ok:core 'https://evil.example/oauth2.googleapis.com')))
    (expect-eq !>(|) !>((endpoint-ok:core 'ftp://localhost/')))
    (expect-eq !>(|) !>((endpoint-ok:core 'https://www.googleapis.com:443@evil.example/')))
  ==
::  a re-read task without PRIORITY clears it (the file's), and a file
::  cannot name this ship's bookkeeping
++  test-keep-meta-priority-and-extra
  =/  old=event:cal  [%todo `at ~ (malt `(list [@t json])`~[['name' s+'t'] ['priority' (numb:enjs:format 2)] ['color' s+'#fff']])]
  =/  new=event:cal  [%todo `at ~ (malt ~[['name' s+'t']])]
  =/  kept=meta:cal  (meta-of:cal (keep-meta:core old new))
  =/  ps  (with-extra:core ~[['X-GRUBBERY-PARENT' 'victim'] ['X-GRUBBERY-KIDS' 'x'] ['X-KEEP' 'k']] ~[['X-GRUBBERY-UID' 'u']])
  ;:  weld
    (expect !>(!(~(has by kept) 'priority')))
    (expect-eq !>(`s+'#fff') !>((~(get by kept) 'color')))
    (expect-eq !>(~[['X-GRUBBERY-UID' 'u'] ['X-KEEP' 'k']]) !>(ps))
  ==
::  an edit that would move an event onto a UID the target holds goes
::  nowhere, and says so (~)
++  test-target-of-refuses-a-taken-uid
  =/  c=calendar:cal  (cals ~[[%a ~[(ent 'x' 'x@t')]] [%b ~[(ent 'x2' 'x@t')]] [%c ~]])
  ;:  weld
    (expect-eq !>(~) !>((target-of:core c `%b %a 'x@t')))
    (expect-eq !>(`%c) !>((target-of:core c `%c %a 'x@t')))
    (expect-eq !>(`%a) !>((target-of:core c `%gone %a 'x@t')))
    (expect-eq !>(c) !>((put-ev-in:core c `%b %a 'x@t' (ev 'y'))))
  ==
::  how far back the reminders fiber looks: the longest alarm set after a
::  start or an end, capped at 31 days; none, nothing
++  test-late-reach
  =/  with
    |=  als=(list alarm:cal)
    ^-  calendar:cal
    (cals ~[[%a ~[`entry:cal`[(ev 'x') 'x@t' '' 0 als ~]]]])
  ;:  weld
    (expect-eq !>(~s0) !>((late-reach:core (with ~))))
    (expect-eq !>(~s0) !>((late-reach:core (with ~[[[%rel ~h1] ''] [[%off & | ~h3] '']]))))
    (expect-eq !>(~h2) !>((late-reach:core (with ~[[[%off & & ~h2] ''] [[%off | & ~m30] '']]))))
    (expect-eq !>(~d31) !>((late-reach:core (with ~[[[%off | & ~d40] '']]))))
  ==
::  a task's alarm at or after its due says due or overdue; a date-only
::  task's "morning of" says due today, and a day on, overdue
++  test-alarm-task-wording
  =/  due=@da  (add at ~h3)
  =/  task=event:cal  [%todo `due ~ (malt ~[['name' s+'taxes']])]
  =/  dated=event:cal  [%todo `~2026.11.2 ~ (malt ~[['name' s+'stamps']])]
  =/  push
    |=  [als=(list alarm:cal) e=event:cal from=@da now=@da]
    (turn (alarm-pushes:core ~[(ref 2)] (alarm-at als e) from now ~) |=([* b=@t *] b))
  ;:  weld
    (expect-eq !>(~['due now']) !>((push ~[[[%rel ~s0] '']] task (sub due ~s1) due)))
    (expect-eq !>(~['overdue 30 min']) !>((push ~[[[%off | & ~m30] '']] task (add due ~m29) (add due ~m30))))
    (expect-eq !>(~['due today']) !>((push ~[[[%off | & ~h9] '']] dated (add ~2026.11.2 ~h8) (add ~2026.11.2 ~h9))))
    (expect-eq !>(~['overdue 1 days']) !>((push ~[[[%off | & ~d1] '']] dated (sub ~2026.11.3 ~h1) ~2026.11.3)))
  ==
::  a Friday-the-13th rule stored by an older version (its bound the
::  COUNT, counted in Fridays) gets the bound that holds its COUNT read
::  monthly, once
++  test-migrate-rules
  =/  st=@da  ~2026.11.13..18.00.00
  =/  rc=recur:cal  [[/lib/rules %rrule] (malt ~[['rrule' s+'FREQ=DAILY;BYDAY=FR;BYMONTHDAY=13;COUNT=4']]) st]
  =/  e=entry:cal  [[%timed rc ~ [%dur ~h1] [`4 (sy ~[2])] (malt ~[['name' s+'f13']])] 'f@t' '' 0 ~ ~]
  =/  c0=calendar:cal  (cals ~[[%a ~[e]]])
  =/  c1=calendar:cal  (migrate-rules:core c0)
  =/  ev1=event:cal  event:(~(got by entries:(~(got by cals.c1) %a)) 'f@t')
  ?>  ?=(%timed -.ev1)
  ;:  weld
    (expect !>((gth (fall dom.bound.ev1 0) 4)))
    (expect-eq !>(~) !>(except.bound.ev1))
    (expect-eq !>(4) !>((count-of:ics recur.ev1 (fall dom.bound.ev1 0))))
    (expect-eq !>(c1) !>((migrate-rules:core c1)))
  ==
::  a write into a Google-linked calendar that is not a pull keeps the
::  entry's own X-GOOGLE- props; a pull's own win, and a local calendar
::  carries none
++  test-google-carry
  =/  old=entry:cal  (ent 'x' 'x@test')
  =.  props.old  ~[['X-GOOGLE-ETAG' '"7"'] ['X-GOOGLE-ID' 'g1'] ['LOCATION' 'here']]
  =/  goo=cal:cal  fresh-cal:cal
  =.  kind.props.goo  %google
  ;:  weld
    (expect-eq !>(~[['X-GOOGLE-ETAG' '"7"'] ['X-GOOGLE-ID' 'g1']]) !>((google-carry:core goo `old ~)))
    (expect-eq !>(~[['X-GOOGLE-ID' 'g2']]) !>((google-carry:core goo `old ~[['X-GOOGLE-ID' 'g2']])))
    (expect-eq !>(~) !>((google-carry:core fresh-cal:cal `old ~)))
    (expect-eq !>(~) !>((google-carry:core goo ~ ~)))
  ==
::  a pass's row goes back field by field, and only where the file still
::  holds what the pass knew: another writer's change stays
++  test-row-merge
  =/  was  (obj ~[['sync_token' s+'t1'] ['mode' s+'edit'] ['retry_ms' (numb:enjs:format 5)]])
  =/  out  (obj ~[['sync_token' s+'t2'] ['mode' s+'edit'] ['retry_ms' (numb:enjs:format 9)]])
  ;:  weld
    ::  nobody else wrote: the pass's fields go in
    (expect-eq !>(out) !>((row-merge:core ~[was] out was)))
    ::  unlinked and linked again meanwhile: the new link's row stays
    =/  fresh  (obj ~[['sync_token' s+'']])
    (expect-eq !>(fresh) !>((row-merge:core ~[was] out fresh)))
    ::  the host changed the mode and the owner asked for a retry: theirs
    ::  stay, the token the pass moved goes in
    =/  now  (obj ~[['sync_token' s+'t1'] ['mode' s+'read'] ['retry_ms' (numb:enjs:format 0)]])
    %+  expect-eq
      !>((obj ~[['sync_token' s+'t2'] ['mode' s+'read'] ['retry_ms' (numb:enjs:format 0)]]))
    !>((row-merge:core ~[was] out now))
    ::  a field its pull saved is still the pass's to change
    =/  pulled  (obj ~[['sync_token' s+'t2'] ['mode' s+'edit'] ['retry_ms' (numb:enjs:format 5)]])
    (expect-eq !>(out) !>((row-merge:core ~[was pulled] out pulled)))
  ==
::  a share's version leaves out what a push to Google stamps, and the
::  order of the moved instances; a real change moves it
++  test-share-tag
  =/  e=entry:cal  (ent 'x' 'x@test')
  =/  stamped=entry:cal  e(props ~[['X-GOOGLE-ETAG' '"9"'] ['X-GRUBBERY-KIDS' '0v1']])
  =/  k1=entry:cal  (ent 'one' 'x@test#1')
  =/  k2=entry:cal  (ent 'two' 'x@test#2')
  ;:  weld
    (expect-eq !>((share-tag:core e ~)) !>((share-tag:core stamped ~)))
    (expect-eq !>((share-tag:core e ~[k1 k2])) !>((share-tag:core e ~[k2 k1])))
    (expect !>(!=((share-tag:core e ~) (share-tag:core (ent 'y' 'x@test') ~))))
    (expect !>(!=((share-tag:core e ~) (share-tag:core e ~[k1]))))
  ==
::  a moment before 1970 goes out below zero and comes back as it went:
::  a birthday from 1950 is not moved to 1970 by an edit
++  test-moment-before-1970
  =/  j  (obj ~[['start_ms' (ms-json:cal ~1950.3.15..12.00.00)] ['due_ms' (ms-json:cal ~2026.11.2)]])
  ;:  weld
    (expect-eq !>(`~1950.3.15..12.00.00) !>((gm:core j 'start_ms')))
    (expect-eq !>(`~2026.11.2) !>((gm:core j 'due_ms')))
    (expect-eq !>(~) !>((gm:core (obj ~[['start_ms' s+'x']]) 'start_ms')))
  ==
::
++  test-init-calendar
  ::  startup normalization ensures %default exists and persists changes
  ::  (raw != out) for bunted, empty-cals, and phase-1 stores, while
  ::  leaving a valid store untouched (raw == out).
  =/  fresh=calendar:cal  fresh-calendar:cal
  =/  empty=calendar:cal  [%2 'Calendar' ~ ~d365 ~]
  =/  old-empty=calendar-1:cal  ['Old' ~ ~d30 ~]
  =/  bunt-raw=*  *calendar:cal
  =/  empty-raw=*  empty
  =/  old-raw=*  old-empty
  =/  fresh-raw=*  fresh
  =/  c-bunt=calendar:cal  (init-calendar:core bunt-raw)
  =/  c-empty=calendar:cal  (init-calendar:core empty-raw)
  =/  c-old=calendar:cal  (init-calendar:core old-raw)
  =/  c-fresh=calendar:cal  (init-calendar:core fresh-raw)
  ;:  weld
    ::  fresh store needs no write on startup
    (expect !>(=(fresh-raw c-fresh)))
    (expect-eq !>(fresh) !>(c-fresh))
    ::  bunted store gets default calendar and differs from raw (triggers write)
    (expect !>(!=(bunt-raw c-bunt)))
    (expect-eq !>(fresh) !>(c-bunt))
    ::  empty cals store gets %default and differs from raw (triggers write)
    (expect !>(!=(empty-raw c-empty)))
    (expect !>((~(has by cals.c-empty) %default)))
    ::  phase-1 empty store lifts to %2 with %default and differs from raw
    (expect !>(!=(old-raw c-old)))
    (expect !>((~(has by cals.c-old) %default)))
    (expect-eq !>('Old') !>(title.c-old))
  ==
::
++  test-synced-cal-id
  ::  %uv calendar ids are always valid @ta knots (with or without '.'
  ::  separators) and round-trip through stap in share road paths; legacy
  ::  %uw ids are still recognized as taken to prevent duplicate linking.
  =/  gid=@t  'primary@fake'
  =/  url=@t  'https://example.test/cal/work/'
  =/  g-id=@ta  (synced-cal-id:core 'g' gid)
  =/  c-id=@ta  (synced-cal-id:core 'c' url)
  =/  s-id=@ta  (synced-cal-id:core 's' '~dep/default')
  =/  short-id=@ta  (crip "g-{(trip (scot %uv 42))}")
  =/  g-old=@ta  (legacy-cal-id:core 'g' gid)
  =/  c-old=@ta  (legacy-cal-id:core 'c' url)
  =/  c0=calendar:cal  fresh-calendar:cal
  =/  c-old-g=calendar:cal  c0(cals (~(put by cals.c0) g-old *cal:cal))
  =/  c-new-g=calendar:cal  c0(cals (~(put by cals.c0) g-id *cal:cal))
  =/  c-old-c=calendar:cal  c0(cals (~(put by cals.c0) c-old *cal:cal))
  =/  share-file=@t  (crip "/shares/{(trip g-id)}.json")
  =/  share-dir=@t   (crip "/shares/{(trip g-id)}")
  =/  short-file=@t  (crip "/shares/{(trip short-id)}.json")
  =/  grps=json  (cal-groups:core (obj ~[[g-id (obj ~[['~wep' s+'edit']])]]))
  =/  gname=@t  (group-name:core g-id 'edit')
  =/  peeks=(list @t)
    ?.  ?=([%o *] grps)  ~
    =/  g=(unit json)  (~(get by p.grps) gname)
    ?.  ?=([~ %o *] g)  ~
    =/  pk=(unit json)  (~(get by p.u.g) 'peek')
    ?.  ?=([~ %a *] pk)  ~
    (murn p.u.pk |=(j=json ?.(?=([%s *] j) ~ `p.j)))
  ;:  weld
    (expect !>(((sane %ta) g-id)))
    (expect !>(((sane %ta) c-id)))
    (expect !>(((sane %ta) s-id)))
    (expect !>(((sane %ta) short-id)))
    ::  both dot-grouped (31-bit mug) and ungrouped (small @uv) forms parse with stap
    (expect !>(?=(^ (rush share-file stap))))
    (expect !>(?=(^ (rush share-dir stap))))
    (expect !>(?=(^ (rush short-file stap))))
    ::  every peek road emitted by cal-groups parses with stap (trailing / trimmed like shell)
    (expect-eq !>(2) !>((lent peeks)))
    (expect !>((levy peeks |=(t=@t =/(tp (trip t) ?=(^ (rush (crip ?:(=('/' (rear tp)) (snip tp) tp)) stap)))))))
    ::  cal-id-taken detects both new %uv and legacy %uw ids
    (expect !>(!(cal-id-taken:core c0 'g' gid)))
    (expect !>((cal-id-taken:core c-old-g 'g' gid)))
    (expect !>((cal-id-taken:core c-new-g 'g' gid)))
    (expect !>((cal-id-taken:core c-old-c 'c' url)))
    (expect !>(!(cal-id-taken:core c-old-g 'c' url)))
  ==
::
::  ==  one calendar's next 8 days, as the family screen reads them
::
::  the store is in New York, and now is 7:00 there on 2026-12-16
++  ny  ^-((unit @t) `'America/New_York')
++  day16  ~2026.12.16..12.00.00
++  kinds  |=(r=rail:tarball (~(get by kind-table:core) name.r))
::  a once event at a New York wall moment, lasting d
++  tev
  |=  [n=@t at=@da d=@dr]
  ^-  event:cal
  [%timed [[/lib/rules %once] ~ at] ny [%dur d] [~ ~] (malt ~[['name' s+n]])]
::  a once all-day event of some days from a date
++  aev
  |=  [n=@t at=@da days=@ud]
  ^-  event:cal
  [%allday [[/lib/rules %once] ~ at] days [~ ~] (malt ~[['name' s+n]])]
++  en  |=([u=@t e=event:cal] ^-(entry:cal [e u '' 0 ~ ~]))
++  store
  |=  l=(list [id=@ta es=(list entry:cal)])
  ^-  calendar:cal
  =/  c=calendar:cal  (cals l)
  c(zone ny)
::  the cache as the nexus builds it, well past the window
++  cache-of  |=(c=calendar:cal (inflate-all:core c kinds (add day16 ~d30)))
++  screen
  |=  [l=(list [id=@ta es=(list entry:cal)]) id=@ta]
  ^-  json
  =/  c=calendar:cal  (store l)
  (next-days:core c (cache-of c) id day16)
++  rows
  |=  j=json
  ^-  (list json)
  ?.  ?=([%o *] j)  ~
  =/  e=(unit json)  (~(get by p.j) 'events')
  ?.(?=([~ %a *] e) ~ p.u.e)
++  uids  |=(j=json (turn (rows j) |=(e=json (gs:core e 'uid'))))
::  one event as the file should hold it
++  row
  |=  [u=@t n=@t l=@da r=@da all=? where=@t series=?]
  ^-  json
  %-  pairs:enjs:format
  :~  ['uid' s+u]
      ['title' s+n]
      ['start' (numb:enjs:format (da-to-ms:cal l))]
      ['end' (numb:enjs:format (da-to-ms:cal r))]
      ['allday' b+all]
      ['location' s+where]
      ['series' b+series]
  ==
::  only the named calendar's events, and a uid both calendars hold
::  comes out as that calendar's copy
++  test-next-days-only-that-calendar
  =/  l=(list [id=@ta es=(list entry:cal)])
    :~  [%a ~[(en 'a1' (tev 'A one' ~2026.12.17..09.00.00 ~h1)) (en 'both' (tev 'A both' ~2026.12.18..09.00.00 ~h1))]]
        [%b ~[(en 'b1' (tev 'B one' ~2026.12.17..10.00.00 ~h1)) (en 'both' (tev 'B both' ~2026.12.19..09.00.00 ~h1))]]
    ==
  ;:  weld
    (expect-eq !>(~['a1' 'both']) !>((uids (screen l %a))))
    (expect-eq !>(~['b1' 'both']) !>((uids (screen l %b))))
    (expect-eq !>(~['A one' 'A both']) !>((turn (rows (screen l %a)) |=(e=json (gs:core e 'title')))))
    (expect-eq !>(~) !>((uids (screen l %nope))))
  ==
::  the window is New York's days, not UTC's: the 15th at 23:30 there
::  is past UTC midnight, and ends as the window opens
++  test-next-days-local-window
  =/  c=calendar:cal
    %-  store
    :~  :-  %a
        :~  (en 'in' (tev 'in' ~2026.12.16..00.30.00 ~m30))
            (en 'eve' (tev 'eve' ~2026.12.15..23.30.00 ~m30))
            (en 'last' (tev 'last' ~2026.12.23..23.30.00 ~m30))
            (en 'late' (tev 'late' ~2026.12.24..00.30.00 ~m30))
    ==  ==
  =/  j=json  (next-days:core c (cache-of c) %a day16)
  =/  u=json  (next-days:core c(zone ~) (cache-of c(zone ~)) %a day16)
  ;:  weld
    (expect-eq !>(`(da-to-ms:cal ~2026.12.16..05.00.00)) !>((gn:core j 'from')))
    (expect-eq !>(`(da-to-ms:cal ~2026.12.24..05.00.00)) !>((gn:core j 'to')))
    (expect-eq !>('America/New_York') !>((gs:core j 'zone')))
    %+  expect-eq
      !>  :~  (row 'in' 'in' ~2026.12.16..05.30.00 ~2026.12.16..06.00.00 | '' |)
              (row 'last' 'last' ~2026.12.24..04.30.00 ~2026.12.24..05.00.00 | '' |)
          ==
    !>((rows j))
    ::  no zone is UTC
    (expect-eq !>(`(da-to-ms:cal ~2026.12.16)) !>((gn:core u 'from')))
    (expect-eq !>(`(da-to-ms:cal ~2026.12.24)) !>((gn:core u 'to')))
    (expect-eq !>('UTC') !>((gs:core u 'zone')))
  ==
::  all-day events by the calendar's dates, at UTC midnight with the end
::  exclusive. A yearly date is all-day and a series.
++  test-next-days-allday-by-date
  =/  j=json
    %+  screen
      :~  :-  %a
          :~  (en 'day' (aev 'day' ~2026.12.16 1))
              (en 'before' (aev 'before' ~2026.12.15 1))
              (en 'after' (aev 'after' ~2026.12.24 1))
              (en 'two' (aev 'two' ~2026.12.15 2))
              (en 'bday' [%date 12 20 (malt ~[['name' s+'bday']])])
      ==  ==
    %a
  %+  expect-eq
    !>  :~  (row 'two' 'two' ~2026.12.15 ~2026.12.17 & '' |)
            (row 'day' 'day' ~2026.12.16 ~2026.12.17 & '' |)
            (row 'bday' 'bday' ~2026.12.20 ~2026.12.21 & '' &)
        ==
  !>((rows j))
::  a weekly event twice, both a series; a once event is not; a moved
::  instance (a # in its uid) is. Sorted by start.
++  test-next-days-series
  =/  wk=event:cal
    :*  %timed
        [[/lib/rules %every] (malt ~[['period' (numb:enjs:format 10.080)]]) ~2026.12.16..18.00.00]
        ny  [%dur ~h1]  [~ ~]  (malt ~[['name' s+'wk']])
    ==
  =/  j=json
    %+  screen
      :~  :-  %a
          :~  (en 'p' wk)
              (en 'one' (tev 'one' ~2026.12.17..09.00.00 ~h1))
              (en 'p#r' (tev 'moved' ~2026.12.18..09.00.00 ~h1))
      ==  ==
    %a
  %+  expect-eq
    !>  :~  (row 'p' 'wk' ~2026.12.16..23.00.00 ~2026.12.17..00.00.00 | '' &)
            (row 'one' 'one' ~2026.12.17..14.00.00 ~2026.12.17..15.00.00 | '' |)
            (row 'p#r' 'moved' ~2026.12.18..14.00.00 ~2026.12.18..15.00.00 | '' &)
            (row 'p' 'wk' ~2026.12.23..23.00.00 ~2026.12.24..00.00.00 | '' &)
        ==
  !>((rows j))
::  a task due in the window is in the cache, and not in the file
++  test-next-days-skips-todos
  =/  c=calendar:cal
    %-  store
    :~  :-  %a
        :~  (en 'task' [%todo `~2026.12.18..15.00.00 ~ (malt ~[['name' s+'task']])])
            (en 'one' (tev 'one' ~2026.12.17..09.00.00 ~h1))
    ==  ==
  =/  ca=cache:cal  (cache-of c)
  ;:  weld
    (expect !>((lien ~(tap in (refs-in:core order.ca)) |=(r=ref:cal =('a/task' eid.r)))))
    (expect-eq !>(~['one']) !>((uids (next-days:core c ca %a day16))))
  ==
::  the title is meta's name, the location its location or ""
++  test-next-days-title-and-location
  =/  m=meta:cal  (malt ~[['name' s+'Swim'] ['location' s+'Hall B']])
  =/  e=event:cal  [%timed [[/lib/rules %once] ~ ~2026.12.17..16.00.00] ny [%dur ~h1] [~ ~] m]
  =/  j=json  (screen ~[[%a ~[(en 'swim' e) (en 'read' (tev 'Read' ~2026.12.18..16.00.00 ~h1))]]] %a)
  %+  expect-eq
    !>  :~  (row 'swim' 'Swim' ~2026.12.17..21.00.00 ~2026.12.17..22.00.00 | 'Hall B' |)
            (row 'read' 'Read' ~2026.12.18..21.00.00 ~2026.12.18..22.00.00 | '' |)
        ==
  !>((rows j))
::  a window over the end of DST is 8 days and an hour: it opens at
::  04:00 UTC and closes at 05:00 UTC. The 6th at 23:30 there is in.
++  test-next-days-across-dst-end
  =/  now=@da  ~2026.10.30..12.00.00
  =/  c=calendar:cal  (store ~[[%a ~[(en 'eve' (tev 'eve' ~2026.11.6..23.30.00 ~m30))]]])
  =/  j=json  (next-days:core c (cache-of c) %a now)
  ;:  weld
    (expect-eq !>(`(da-to-ms:cal ~2026.10.30..04.00.00)) !>((gn:core j 'from')))
    (expect-eq !>(`(da-to-ms:cal ~2026.11.7..05.00.00)) !>((gn:core j 'to')))
    %+  expect-eq
      !>(~[(row 'eve' 'eve' ~2026.11.7..04.30.00 ~2026.11.7..05.00.00 | '' |)])
    !>((rows j))
  ==
::  events at the same instant come out by uid, alphabetically
++  test-next-days-tie-by-uid
  =/  at=@da  ~2026.12.17..09.00.00
  =/  j=json
    %+  screen
      :~  :-  %a
          :~  (en 'c1' (tev 'c' at ~h1))
              (en 'a9' (tev 'a' at ~h1))
              (en 'd0' (tev 'd' at ~h1))
              (en 'b2' (tev 'b' at ~h1))
      ==  ==
    %a
  (expect-eq !>(~['a9' 'b2' 'c1' 'd0']) !>((uids j)))
::  New York's clocks go back at 06:00 UTC on 2026-11-01: midnight before
::  is 04:00 UTC, the one after 05:00 UTC. A midnight exactly gives the
::  next one.
++  test-next-midnight-dst
  ;:  weld
    (expect-eq !>(~2026.11.1..04.00.00) !>((next-midnight:core ny ~2026.11.1..03.30.00)))
    (expect-eq !>(~2026.11.2..05.00.00) !>((next-midnight:core ny ~2026.11.1..12.00.00)))
    (expect-eq !>(~2026.11.2) !>((next-midnight:core ~ ~2026.11.1..12.00.00)))
    (expect-eq !>(~2026.11.3) !>((next-midnight:core ~ ~2026.11.2)))
    (expect-eq !>(~2026.12.17..05.00.00) !>((next-midnight:core ny ~2026.12.16..05.00.00)))
  ==
--
