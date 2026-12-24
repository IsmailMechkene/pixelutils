/**
 * WordPerfect character sets as Unicode code points in hexadecimal. "a-b" is a
 * run of consecutive characters and 0 a symbol that Unicode does not have.
 * The values follow the character tables in Corel's file format documents and
 * were compared with those of Apache Tika. The separate comma accents of set 1
 * are apostrophes here, because that is what writers used them for.
 */
const commonSets: Readonly<Record<number, string>> = {
  1: `300 b7 303 302 335 338 301 308 304 2019 2019 2019 326 2019 b0 307 30b
    327 328 30c 337 305 306 df 138 237 c1 e1 c2 e2 c4 e4 c0 e0 c5 e5 c6
    e6 c7 e7 c9 e9 ca ea cb eb c8 e8 cd ed ce ee cf ef cc ec d1 f1 d3
    f3 d4 f4 d6 f6 d2 f2 da fa db fb dc fc d9 f9 178 ff c3 e3 110 111
    d8 f8 d5 f5 dd fd d0 f0 de fe 102 103 100 101 104-107 10c 10d
    108-10b 10e 10f 11a 11b 116 117 112 113 118 119 1f4 1f5 11e 11f 1e6
    1e7 122 123 11c 11d 120 121 124-127 130 69 12a 12b 12e 12f 128 129
    132-137 139 13a 13d 13e 13b 13c 13f-144 0 149 147 148 145 146 150
    151 14c 14d 152-155 158 159 156 157 15a 15b 160 161 15e 15f 15c 15d
    164 165 162 163 166 167 16c 16d 170 171 16a 16b 172 173 16e 16f 168
    169 174-177 179 17a 17d 17e 17b 17c 14a 14b 0 0 0 0 0 0 0 0 0 0 0 0
    0 0 1ef2 1ef3 10e 10f 1a0 1a1 1af 1b0 114 115 12c 12d 49 131 14e
    14f`,
  2: `2b9-2bb 0 2bd 2bc 0 2be 2bf 310 2d0 2d1 306 32e 329 2c8 2cc 2c9-2cb
    2cd-2cf 2c6 2c7 2dc 325 2da 32d 32c 323 308 324 31c-322 32a 32b 2d2
    2d3 361 356 5f 2017 33e 2db 327 233 30d 2b0 2b6 250-253 299 254 255
    297 256-25d 29a 25e 25f 278 261 260 262 29b 263-267 29c 268 26a 269
    29d 29e 26b-26d 29f 26e 28e 26f-274 276 277 2a0 279-288 275 289 28a
    28c 28b 28d 3c7 28f-296 2a1 2a2 298 2a3-2a8`,
  3: `2591-2593 2588 258c 2580 2590 2584 2500 2502 250c 2510 2518 2514
    251c 252c 2524 2534 253c 2550 2551 2554 2557 255d 255a 2560 2566
    2563 2569 256c 2552 2555 255b 2558 2553 2556 255c 2559 255e 2565
    2561 2568 255f 2564 2562 2567 256b 256a 2574-257c 257e 257d 257f
    251f 2522 251e 2521 252e 2532 252d 2531 2527 2526 252a 2529 2536
    253a 2535 2539 2541 2546 253e 2540 2544 254a 253d 2545 2548 2543
    2549 2547`,
  4: `25cf 25cb 25a0 2022 2a b6 a7 a1 bf ab bb a3 a5 20a7 192 aa ba bd bc
    a2 b2 207f ae a9 a4 be b3 201b 2019 2018 201f 201d 201c 2013 2014
    2039 203a 25cb 25a1 2020 2021 2122 2120 211e 25cf 25e6 25a0 25aa
    25a1 25ab 2012 fb00 fb03 fb04 fb01 fb02 2026 24 20a3 20a2 20a0 20a4
    201a 201e 2153 2154 215b-215e 24c2 24c5 20ac 2105 2106 2030 2116
    2014 b9 2409 240c 240d 240a 2424 240b 267c 20a9 20a6 20a8 0 0 0 0 0
    0 0 0 0 0 0 1d11 1d12`,
  5: `2661 2662 2667 2664 2642 2640 263c 263a 263b 266a 266c 25ac 2302
    203c 221a 21a8 2310 2319 25d8 25d9 21b5 2104 261c 23b5 2610 2612
    2639 266f 266d 266e 260e 231a 231b 2701-2704 260e 2706-2709 261b
    261e 270c-2727 2605 2606 272a-274b 25cf 274d 25a0 274f-2752 25b2
    25bc 25c6 2756 25d7 2758-275e 2036 2033 0 0 0 0 2329 232a 5b 5d 0 0
    0 0 0 0 0 2190 0 0 0 0 0 21e8 21e6 2794 0 0 0 0 0 25d6 0 0
    2761-2767 2663 2666 2665 2660 2780-2789 2776-2794 2192 2194 2195
    2798-27af 0 27b1-27be`,
  6: `2212 b1 2264 2265 221d 2f 2215 2216 f7 2223 27e8 27e9 223c 2248
    2261 2208 2229 2225 2211 221e ac 2192 2190 2191 2193-2195 25b8 25c2
    25b4 25be 22c5 b7 2218 2219 212b b0 b5 203e d7 222b 220f 2213 2207
    2202 2032 2033 2192 212f 2113 210f 2111 211c 2118 21c4 21c6 21d2
    21d0 21d1 21d3-21d5 2197 2198 2196 2199 222a 2282 2283 2286 2287
    220d 2205 2308-230b 226a 226b 2220 2297 2295 2296 2a38 2299 2227
    2228 22bb 22a4 22a5 2312 22a2 22a3 25a1 25a0 25ca 25c6 27e6 27e7
    2260 2262 2235 2234 2237 222e 2112 212d 2128 2118 20dd 29cb 25c7
    22c6 2034 2210 2243 2245 227a 227c 227b 227d 2203 2200 22d8 22d9
    228e 228a 228b 2293 2294 228f 2291 22e4 2290 2292 22e5 25b3 25bd
    25c3 25b9 22c8 2323 2322 25ef 219d 21a9 21aa 21a3 21bc 21bd 21c0
    21c1 21cc 21cb 21bf 21be 21c3 21c2 21c9 21c7 22d3 22d2 22d0 22d1
    229a 229b 229d 2127 2221 2222 25c3 25b9 25b5 25bf 2214 2250 2252
    2253 224e 224d 22a8 2258 226c 285 2605 226e 2270 226f 2271 2241
    2244 2247 2249 2280 22e0 2281 22e1 2284 2285 2288 2289 0 0 22e2
    22e3 2226 2224 226d 2204 2209 2247 2130 2131 2102 0 2115 211d 225f
    22be 220b 22ef 2026 22ee 22f1 0 20e1 2b 2d 3d 2a 2032-2034 210b
    2118 2272 2273 0`,
  7: `2320 2321 23a5 23bd 221a 0 2211 220f 2210 222b 222e 0 0 0 0 0 0 0 0
    0 0 0 0 0 0 23a7-23aa 0 0 0 0 23ab-23ad 23aa 0 0 0 0 0 0 0 0 0 0 0
    0 0 0 0 0 0 0 0 0 0 0 0 0 222a 222b 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0
    0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 239b 239d 239c 0
    0 0 0 239e 23a8 239f 0 0 0 0 23a1 23a3 23a2 0 20aa 0 0 23a4 23a6
    23a5 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 22c3 22c2 228e 2a04 2294 2a06
    2227 22c0 2228 22c1 2297 2a02 2295 2a01 2299 2a00 0 0 0 0 0 0 0 0 0
    0 0 0 0 0 0 0 0 0 0 0 229d 0 2238 0 27e6 0 0 0 0 0 0 27e7 0 0 0 0 0
    0 0 0 21bc 21bd 0 296c 296d 296a 296b 0 21c9 21c7 0 0 0 0 0 0 21be
    21bf 21c3 21c2 0 2293 2a05 23a1 0 0 0 0 0`,
  8: `391 3b1 392 3b2 392 3d0 393 3b3 394 3b4 395 3b5 396 3b6 397 3b7 398
    3b8 399 3b9 39a 3ba 39b 3bb 39c 3bc 39d 3bd 39e 3be 39f 3bf 3a0 3c0
    3a1 3c1 3a3 3c3 3a3 3c2 3a4 3c4 3a5 3c5 3a6 3c6 3a7 3c7 3a8 3c8 3a9
    3c9 386 3ac 388 3ad 389 3ae 38a 3af 3aa 3ca 38c 3cc 38e 3cd 3ab 3cb
    38f 3ce 3b5 3d1 3f0 3d6 3f1 3c2 3d2 3d5 3c9 37e 387 374 375 384 a8
    385 1fed 1fef 1fc0 1fbd 1ffe 37a 1fce 1fde 1fcd 1fdd 1fcf 1fdf 384
    1fef 1fc0 1fbd 1ffe 1fce 1fde 1fcd 1fdd 1fcf 1fdf 1f70 1fb6 1fb3
    1fb4 1fb2 1fb7 1f00 1f04 1f02 1f06 1f80 1f84 1f82 1f86 1f01 1f05
    1f03 1f07 1f81 1f85 1f83 1f87 1f72 1f10 1f14 1f12 1f11 1f15 1f13
    1f74 1fc6 1fc3 1fc4 1fc2 1fc7 1f20 1f24 1f22 1f26 1f90 1f94 1f92
    1f96 1f21 1f25 1f23 1f27 1f91 1f95 1f93 1f97 1f76 1fd6 390 1fd2
    1f30 1f34 1f32 1f36 1f31 1f35 1f33 1f37 1f78 1f40 1f44 1f42 1f41
    1f45 1f43 1fe5 1fe4 1f7a 1fe6 3b0 1fe2 1f50 1f54 1f52 1f56 1f51
    1f55 1f53 1f57 1f7c 1ff6 1ff3 1ff4 1ff2 1ff7 1f60 1f64 1f62 1f66
    1fa0 1fa4 1fa2 1fa6 1f61 1f65 1f63 1f67 1fa1 1fa5 1fa3 1fa7 3da 3dc
    3de 3e0`,
  9: `5d0-5ea 5be 5c0 5c3 5f3 5f4 5b0-5b9 5b9 5bb-5bd 5bf 5b7 fb1e
    5f0-5f2 fb1f 591 596 0 5a4 59a 59b 5a3 5a5-5a7 5a2 592-595 597-599
    5a8 5f3 5f3 5f4 0 5a9 5a0 59f 5ab 5ac 5af 5c4 5aa fb30 fb31 5d1
    fb32-fb35 fb4b fb36 5d7 fb38 fb39 fb1d fb3b fb3a 5da 5da 5da 5da
    5da 5da fb3c fb3e fb40 5d5 fb41 fb44 5e4 fb46 fb47 fb2b fb2d fb2a
    fb2c fb4a 5dc fb3c fb49 20aa`,
  10: `410 430 411 431 412 432 413 433 414 434 415 435 401 451 416 436 417
    437 418 438 419 439 41a 43a 41b 43b 41c 43c 41d 43d 41e 43e 41f 43f
    420 440 421 441 422 442 423 443 424 444 425 445 426 446 427 447 428
    448 429 449 42a 44a 42b 44b 42c 44c 42d 44d 42e 44e 42f 44f 4d8 4d9
    403 453 490-493 402 452 404 454 404 454 496 497 405 455 0 0 418 438
    406 456 407 457 0 0 408 458 40c 45c 49a 49b 4c3 4c4 49c 49d 409 459
    4a2 4a3 40a 45a 47a 47b 460 461 40b 45b 40e 45e 4ee 4ef 4ae-4b1 194
    263 4b2 4b3 425 445 4ba 4bb 47e 47f 40f 45f 4b6-4b9 428 448 462 463
    466 467 46a 46b 46e-475 410 430 415 435 404 454 418 438 406 456 407
    457 41e 43e 423 443 42b 44b 42d 44d 42e 44e 42f 44f 410 430 400 450
    401 451 40d 45d 41e 43e 423 443 42b 44b 42d 44d 42e 44e 42f 44f 301
    300 308 306 326 328 304 0 201e 201c 10d0-10d6 10f1 10d7-10dc 10f2
    10dd-10e3 10f3 10e4-10ee 10f4 10ef 10f0 10f5 10f6 10e3`,
  11: `ff61-ff9f`,
  13: `0 0 0 0 0 0 0 0 0 0 64e fe77 64f fe79 650 fe7b 64b 64c 64c 64d 652
    fe7f 651 fe7d fc60 fcf2 fc61 fcf3 fc62 fcf4 64b fc5e fc5e fc5f 653
    670 654 0 60c 61b 61f 66d 66a bb ab 29 28 661-669 660 662 627 fe8e
    628 fe91 fe92 fe90 62a fe97 fe98 fe96 62b fe9b fe9c fe9a 62c fe9f
    fea0 fe9e 62d fea3 fea4 fea2 62e fea7 fea8 fea6 62f feaa 630 feac
    631 feae 632 feaf 633 feb3 feb4 feb2 634 feb7 feb8 feb6 635 febb
    febc feba 636 febf fec0 febe 637 fec3 fec4 fec2 638 fec7 fec8 fec6
    639 fecb fecc feca 63a fecf fed0 fece 641 fed3 fed4 fed2 642 fed7
    fed8 fed6 643 fedb fedc feda 644 fedf fee0 fede 645 fee3 fee4 fee2
    646 fee7 fee8 fee6 647 feeb feec feea 629 fe94 648 feee 64a fef3
    fef4 fef2 649 fef3 fef4 fef0 621 623 fe84 625 fe88 624 fe86 626
    fe8b fe8c fe8a fd3d fd3c 622 fe82 671 fb51 fefb fefc fef7-fefa 0
    fefc fef5 fef6 0 0 fdf2 640 640`,
  14: `0 0 0 0 0 0 0 615 0 0 0 0 0 0 0 0 615 0 0 0 0 0 0 0 0 6d4 0 0 b0 0
    65a 0 65a 659 0 0 654 64c fc5e 65a 65a 6f4 6f4-6f6 6f6-6f8 67b fb54
    fb55 fb53 680 fb5c fb5d fb5b 67e fb58 fb59 fb57 679 fb68 fb69 fb67
    67c 67c 67c 67c 67f fb64 fb65 fb63 67d 67d 67d 67d 67a fb60 fb61
    fb5f 684 fb74 fb75 fb73 683 fb78 fb79 fb77 686 fb7c fb7d fb7b 687
    fb80 fb81 fb7f 685 685 685 685 681 681 681 681 688 fb89 689 689 68c
    fb85 68e fb87 68a 68a 68d fb83 693 693 691 fb8d 699 699 695 695 692
    692 698 fb8b 696 696 75b 75b 69a 69a 69a 69a 6a0 6a0 6a0 6a0 6a4
    fb6c fb6d fb6b 6a6 fb70 fb71 fb6f 6a9 fb90 fb91 fb8f 643 fedb fedc
    feda 6aa 6aa 6aa 6aa 6af fb94 fb95 fb93 6af fb94 fb95 fb93 6ab 6ab
    6ab 6ab 6b1 fb9c fb9d fb9b 6b3 fb98 fb99 fb97 6b5 6b5 6b5 6b5 0 0
    6ba 0 0 fb9f 6bc 6bc 6bc 6bc 6bb fba2 fba3 fba1 6c6 fbda 0 0 6ca
    6ca 6c1 fba8 fba9 fba7 6ce 6ce 6ce 6ce 6d2 fbaf 6d1 6d1 6d1 6d1 6c0
    fba5`,
};

const version5Sets: Readonly<Record<number, string>> = {
  2: `323 324 2da 325 2bc 32d 2017 5f 138 32e 33e 2018 0 2bd 2db 327 321
    322 30d 2019 329 0 621 2be 306 310 2032 2034`,
  5: `2665 2666 2663 2660 2642 2640 263c 263a 263b 266a 266c 25ac 2302
    203c 221a 21a8 2310 2319 25d8 25d9 21b5 261e 261c 2713 2610 2612
    2639 266f 266d 266e 260e 231a 231b 2104 23b5`,
  8: `391 3b1 392 3b2 392 3d0 393 3b3 394 3b4 395 3b5 396 3b6 397 3b7 398
    3b8 399 3b9 39a 3ba 39b 3bb 39c 3bc 39d 3bd 39e 3be 39f 3bf 3a0 3c0
    3a1 3c1 3a3 3c3 3a3 3c2 3a4 3c4 3a5 3c5 3a6 3c6 3a7 3c7 3a8 3c8 3a9
    3c9 3ac-3af 3ca 3cc 3cd 3cb 3ce 3b5 3d1 3f0 3d6 1fe5 3d2 3c6 3c9
    37e 387 384 a8 385 1fed 1fef 1fc0 1fbd 1fbf 1fbe 1fce 1fde 1fcd
    1fdd 1fcf 1fdf 384 1fef 1fc0 1fbd 1fbf 1fce 1fde 1fcd 1fdd 1fcf
    1fdf 1f70 1fb6 1fb3 1fb4 1fb7 1f00 1f04 1f02 1f06 1f80 1f84 1f86
    1f01 1f05 1f03 1f07 1f81 1f85 1f87 1f72 1f10 1f14 1f13 1f11 1f15
    1f13 1f74 1fc6 1fc3 1fc4 1fc2 1fc7 1f20 1f24 1f22 1f26 1f90 1f94
    1f96 1f21 1f25 1f23 1f27 1f91 1f95 1f97 1f76 1fd6 390 1fd2 1f30
    1f34 1f32 1f36 1f31 1f35 1f33 1f37 1f78 1f40 1f44 1f42 1f41 1f45
    1f43 1f7a 1fe6 3b0 1fe3 1f50 1f54 1f52 1f56 1f51 1f55 1f53 1f57
    1f7c 1ff6 1ff3 1ff4 1ff2 1ff7 1f60 1f64 1f62 1f66 1fa0 1fa4 1fa6
    1f61 1f65 1f63 1f67 1fa1 1fa5 1fa7 374 375 3db 3dd 3d9 3e1 386
    388-38a 38c 38e 38f 3aa 3ab 1fe5`,
  9: `5d0-5ea 5be 5c0 5c3 5f3 5f4 5b0-5bd 5bf 5b7 fbe1 5f0-5f2 591 596
    5ad 5a4 59a 59b 5a3 5a5-5a7 9aa 592-595 597-599 5a8 59c-59e 5a1 5a9
    5a0 59f 5ab 5ac 5af 5c4 544 5d0 fb31-fb35 fb4b fb36 5d7 fb38 fb39
    fb3b fb3a 5da 5da 5da 5da 5da 5da fb3c fb3e fb40 5df fb41 fb44 fb46
    fb47 fb2b fb2d fb2a fb2c fb4a fb4c fb4e fb1f fb1d`,
  10: `410 430 411 431 412 432 413 433 414 434 415 435 401 451 416 436 417
    437 418 438 419 439 41a 43a 41b 43b 41c 43c 41d 43d 41e 43e 41f 43f
    420 440 421 441 422 442 423 443 424 444 425 445 426 446 427 447 428
    448 429 449 42a 44a 42b 44b 42c 44c 42d 44d 42e 44e 42f 44f 490 491
    402 452 403 453 404 454 405 455 406 456 407 457 408 458 409 459 40a
    45a 40b 45b 40c 45c 40e 45e 40f 45f 462 463 472-475 46a 46b a640
    a641 429 449 4c0 4cf 466 467 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0
    0 400 450 0 0 40d 45d 0 0 0 0 0 0 0 0 0 0 0 0 301 300`,
  13: `0 0 0 0 0 0 0 0 0 0 64e fe77 64f fe79 650 fe7b 64b 64c 64c 64d 652
    fe7f 651 fe7d fc60 0 fc61 0 fc62 0 0 fc5e fc5e fc5f 653 0 654 60c
    61b 61f 66d 661-669 660 6f2 627 fe8e 628 fe91 fe92 fe90 62a fe97
    fe98 fe96 62b fe9b fe9c fe9a 62c fe9f fea0 fe9e 62d fea3 fea4 fea2
    62e fea7 fea8 fea6 62f feaa 630 feac 631 feae 632 feb0 633 feb3
    feb4 feb2 634 feb7 feb8 feb6 635 febb febc feba 636 febf fec0 febe
    637 fec3 fec4 fec2 638 fec7 fec8 fec6 639 fecb fecc feca 63a fecf
    fed0 fece 641 fed3 fed4 fed2 642 fed6 fed8 fed6 643 fedb fedc feda
    644 fedf fee0 fede 645 fee3 fee4 fee2 646 fee7 fee8 fee6 647 feeb
    feec feea 629 fe94 648 feee 64a fef3 fef4 fef2 649 fef0 621 623
    fe84 625 fe88 624 fe86 626 fe8b fe8c fe8a fd3d fd3c 622 fe82 2c6
    fefb fefc fef7-fefa 0 0 fef5 fef6 0 0 fdf2 640 640 671 fb51 66a bb
    ab fd3f fd3e`,
};

/** Characters that need more than one 16-bit unit. */
const composedCharacters: Readonly<Record<number, string>> = {
  [0x019c]: "\u02bcN",
  [0x01d4]: "D\u0304",
  [0x01d5]: "d\u0304",
  [0x01d6]: "L\u0304",
  [0x01d7]: "l\u0304",
  [0x01d8]: "N\u0304",
  [0x01d9]: "n\u0304",
  [0x01da]: "R\u0300",
  [0x01db]: "r\u0300",
  [0x01dc]: "S\u0304",
  [0x01dd]: "s\u0304",
  [0x01de]: "T\u0304",
  [0x01df]: "t\u0304",
  [0x01e0]: "Y\u0306",
  [0x01e1]: "y\u0306",
  [0x0464]: "\u{1d11e}",
  [0x0465]: "\u{1d122}",
};

const acuteCyrillic = "АаЕеИиОоУуЫыЭэЮюЯя";
const graveCyrillic = "АаЕеЁёИиОоУуЫыЭэЮюЯя";
const cp437 =
  "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0";
const cp437Low = "☺☻♥♦♣♠•◘○◙♂♀♪♫☼►◄↕‼¶§▬↨↑↓→←∟↔▲▼";

/** Shown for a symbol that has no Unicode character. */
export const unknownCharacter = "\ufffd";

function decodeSet(source: string) {
  return source.split(/\s+/).flatMap((entry) => {
    const [first, last = first] = entry
      .split("-")
      .map((value) => Number.parseInt(value, 16));
    return Array.from({ length: last - first + 1 }, (_, index) =>
      first === 0 ? unknownCharacter : String.fromCharCode(first + index),
    );
  });
}

const decodedSets = new Map<string, readonly string[]>();

function lookUp(source: string | undefined, code: number) {
  if (!source) return undefined;
  let characters = decodedSets.get(source);
  if (!characters) {
    characters = decodeSet(source);
    decodedSets.set(source, characters);
  }
  return characters[code];
}

/** Characters 1 to 32 in the text of a WordPerfect 6 document. */
export const version6LowCharacters = "åÅæÆäÄáàâãÃçÇëéÉèêíñÑøØõÕöÖüÜúùß";

/** Unicode text for a character of one of WordPerfect's own sets. */
export function getWordPerfectCharacter(
  set: number,
  code: number,
  version: 5 | 6,
): string {
  if (set === 0) {
    return code >= 0x20 && code < 0x7f
      ? String.fromCharCode(code)
      : unknownCharacter;
  }
  if (version === 5 && set === 10 && code >= 110 && code < 148) {
    const grave = code >= 128;
    return grave
      ? `${graveCyrillic[code - 128]}\u0300`
      : `${acuteCyrillic[code - 110]}\u0301`;
  }
  return (
    composedCharacters[set * 256 + code] ??
    (version === 5 ? lookUp(version5Sets[set], code) : undefined) ??
    lookUp(commonSets[set], code) ??
    unknownCharacter
  );
}

/** WordPerfect 4.2 uses the character set of the first IBM PCs. */
export function getDosCharacter(code: number): string {
  if (code >= 0x80) return cp437[code - 0x80];
  if (code >= 0x20) return code === 0x7f ? "⌂" : String.fromCharCode(code);
  return code === 0 ? "" : cp437Low[code - 1];
}
