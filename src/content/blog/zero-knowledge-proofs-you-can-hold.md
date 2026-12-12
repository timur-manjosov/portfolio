---
title: "Zero-knowledge proofs you can hold: Schnorr in a group of order 11"
description: "The Schnorr identification protocol in a group of order 11: completeness, soundness, the simulator, Fiat–Shamir and nonce reuse, each recomputed by a script."
date: 2026-12-12
topic: cryptography
draft: false
status: ready
---

## The problem

A prover holds a secret exponent $x$. The value $y = g^x \bmod p$ is public. The prover wants to convince a verifier that it knows $x$, and the verifier should learn nothing from the exchange that it could not have computed from $y$ alone. Sending $x$ convinces but reveals everything. Sending nothing reveals nothing and convinces no one.

The standard illustration is a ring-shaped cave whose two passages meet at a door that opens only with a secret word: the prover walks into one passage out of sight, the verifier then calls out which passage to return by, and only someone who knows the word can comply every time.[^1] A prover without the word must guess the call in advance, so repeated rounds expose it quickly, yet the verifier never sees the door open.

The toy setting uses $p = 23$. The multiplicative group $(\mathbb{Z}/23\mathbb{Z})^*$ has 22 elements, and $g = 2$ has order 11 in it. Its powers are:

| Exponent $k$ | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Power $g^k \bmod 23$ | 1 | 2 | 4 | 8 | 16 | 9 | 18 | 13 | 3 | 6 | 12 |

All computation happens inside the subgroup $\langle g \rangle$ formed by these 11 elements.[^2] Its order $q = 11$ is prime, so exponents live in $\mathbb{Z}/11\mathbb{Z}$, which is a field. Every non-zero difference of exponents has an inverse mod 11, and the soundness argument below needs exactly that. The secret is $x = 7$. The public key is $y = 2^7 \bmod 23 = 13$.

Intuition misleads here for the first time. The public key determines $x$ completely: reading the table from $k = 0$ upward, 13 is the eighth entry. So "zero knowledge" cannot mean that $x$ is hidden in an absolute sense. It means that a run of the protocol adds nothing to what $y$ already says. Whether $x$ is hard to compute from $y$ is a separate assumption, the hardness of the discrete logarithm, and in this group it fails completely. The toy group is for watching the mechanics, not for keeping anything secret.

## The protocol in three moves

Both sides know $p$, $q$, $g$ and $y$. Only the prover knows $x$. One round has three messages.

1. **Commit.** The prover picks a nonce $r$ uniformly from $\{0, \dots, q-1\}$ and sends $t = g^r \bmod p$.
2. **Challenge.** The verifier picks $c$ uniformly from $\{0, \dots, q-1\}$ and sends it.
3. **Respond.** The prover sends $s = (r + c\,x) \bmod q$.

The verifier accepts if and only if

$$g^s \equiv t \cdot y^c \pmod p.$$

Schnorr's paper uses other letters and a public key of the form $g^{-x}$; the protocol is the same up to that sign.[^3] One worked round:

| Move | Direction | Computation | Value |
|---|---|---|---|
| Setup | prover only | secret $x$ | 7 |
| Setup | public | $y = 2^7 \bmod 23$ | 13 |
| Commit | prover only | nonce $r$ | 4 |
| Commit | prover → verifier | $t = 2^4 \bmod 23$ | 16 |
| Challenge | verifier → prover | $c$ | 5 |
| Respond | prover → verifier | $s = (4 + 5 \cdot 7) \bmod 11 = 39 \bmod 11$ | 6 |
| Check | verifier | $g^s = 2^6 \bmod 23$ | 18 |
| Check | verifier | $y^c = 13^5 \bmod 23$ | 4 |
| Check | verifier | $t \cdot y^c = 16 \cdot 4 \bmod 23 = 64 \bmod 23$ | 18 |

Both sides of the check equal 18, so the verifier accepts.

Two moduli appear, and mixing them up is the most common error by hand. Group elements ($t$, $y$, $g^s$) are reduced mod $p = 23$. Exponents ($r$, $c$, $x$, $s$) are reduced mod $q = 11$, because $g^{11} = 1$ makes the powers of $g$ repeat with period 11. Reducing 39 mod 23 instead gives 16, and $2^{16} \bmod 23 = 9$, which fails the check.

The order of the messages matters as much as their content. The prover commits to $t$ before it sees $c$. Soundness and zero knowledge both turn on this order.

## Completeness

An honest prover always passes. Since $g^q \equiv 1 \pmod p$, reducing the exponent mod $q$ does not change $g^s$, and

$$g^s = g^{r + c x} = g^r \cdot (g^x)^c = t \cdot y^c \pmod p.$$

The script checks this for all 121 pairs $(r, c)$.

## Soundness

The obvious cheating strategy is to guess the challenge in advance. A prover without $x$ picks $c^*$ and $s^*$, then sends the commitment $t = g^{s^*} y^{-c^*}$. If the verifier happens to send $c^*$, the answer $s^*$ passes, since $g^{s^*} = t\,y^{c^*}$ by construction. Against any other challenge $c$ it fails: passing would require $y^{c - c^*} = 1$, and $y$ has order 11. The script tries all 121 choices of $(c^*, s^*)$, and each survives exactly one of the 11 challenges. The cheater passes with probability $1/11$.

Whether a cleverer cheater can do better is settled by the extractor. Suppose a prover, after sending some $t$, can answer two different challenges $c_1 \neq c_2$ with accepting responses $s_1$ and $s_2$. Dividing the two verification equations removes $t$:

$$g^{s_1 - s_2} = y^{c_1 - c_2} = g^{x (c_1 - c_2)},$$

so $s_1 - s_2 \equiv x (c_1 - c_2) \pmod q$, and

$$x = (s_1 - s_2)(c_1 - c_2)^{-1} \bmod q.$$

The inverse exists because $q$ is prime and $c_1 \not\equiv c_2$.

Take the commitment $t = 16$ from the worked round ($r = 4$). The challenge $c_1 = 5$ gets the answer $s_1 = 6$, and the challenge $c_2 = 9$ gets $s_2 = 1$. Then $s_1 - s_2 = 5$ and $c_1 - c_2 = -4 \equiv 7 \pmod{11}$. The inverse of 7 mod 11 is 8, since $7 \cdot 8 = 56 \equiv 1$. So $x = 5 \cdot 8 = 40 \equiv 7 \pmod{11}$, the secret. The script repeats this for every commitment and every ordered pair of distinct challenges, 1,210 cases, and recovers 7 each time.

From there a counting argument bounds every cheater. Fix all of a cheater's internal randomness; then its commitment $t$ is fixed. If, for that $t$, it can answer two challenges, the extractor turns the two answers into $x$. If it can answer at most one challenge for every choice of randomness, it passes with probability at most $1/q$. A prover that passes more often than $1/q$ therefore has $x$ inside it, in the sense that $x$ can be computed from its answers. The two-transcript property is called special soundness. It makes the protocol a proof of knowledge with knowledge error $1/q$.

Two points run against intuition. First, the protocol does not prove that $x$ exists: every element of $\langle g \rangle$ is a power of $g$, so that needs no proof. It shows that the prover can produce $x$, a statement about the prover, not about $y$. Second, in this group the argument carries no weight, since anyone can find $x$ by searching 11 exponents. Special soundness means something only where discrete logarithms are hard.

Repetition lowers the cheating probability to $(1/11)^k$ after $k$ independent rounds. Six rounds push it below one in a million: $11^6 = 1{,}771{,}561$, while $11^5 = 161{,}051$ is not enough. Signature schemes such as BIP 340 do not repeat. They run one round with a challenge space of about $2^{256}$ values, so $1/q$ is negligible at once.

## Zero knowledge

The simulator is the cheater's trick from the previous section, used as a proof tool. It picks $c$ and $s$ uniformly, sets

$$t = g^s \cdot y^{-c} \bmod p,$$

and outputs $(t, c, s)$. The transcript is accepting by construction, and $x$ is never used. In the toy group $y^{-1} = 16$, because $13 \cdot 16 = 208 \equiv 1 \pmod{23}$. For $c = 5$ and $s = 6$ the simulator computes $y^{-5} = 6$ and $t = 18 \cdot 6 \bmod 23 = 16$. Its output $(16, 5, 6)$ is exactly the transcript of the worked round, produced without $x$.

That single coincidence is general, and the toy group is small enough to count it out. An honest run with an honest verifier picks $(r, c)$ uniformly from 121 pairs and outputs $(g^r, c, (r + c x) \bmod q)$. The simulator picks $(c, s)$ uniformly from 121 pairs and outputs $(g^s y^{-c}, c, s)$. The script builds both lists and compares them as multisets. Each contains 121 distinct transcripts, each with probability $1/121$, and the two are equal. Both also equal the set of all accepting triples: 121 of the 1,331 triples $(t, c, s)$ with $t \in \langle g \rangle$. For every pair $(t, c)$ exactly one $s$ is accepted, so both procedures produce the uniform distribution on the same 121-element set. The distributions are identical, not merely close. This is called perfect honest-verifier zero knowledge.

Intuition objects at this point. If anyone can produce accepting transcripts without $x$, why does a real run convince anyone? The answer is the order of the moves. The simulator chooses $c$ before $t$. A real verifier chooses $c$ after receiving $t$, and the soundness argument shows that answering a challenge fixed after the commitment requires $x$. The conviction lies in the verifier's knowledge of how the transcript came about, not in the transcript itself. A recorded run proves nothing to a third party, because the third party cannot tell it from a simulated one.[^4]

The reduction mod $q$ in the response is part of what makes this work. Suppose the prover sent $s = r + c x$ as an ordinary integer. Verification still passes, because $g^{11} = 1$. But for $r = 4$ and $c = 10$ the response is 74, and since $0 \le r \le 10$ the secret must satisfy $0 \le 74 - 10x \le 10$, which leaves only $x = 7$. Of the 121 unreduced transcripts, 25 pin down $x$ from $(c, s)$ alone. The unreduced responses also range up to 80, while the simulator only outputs values from 0 to 10, so the two distributions differ visibly.

What the counting proves, and what it does not:

- It proves honest-verifier zero knowledge for one run in this group. If $c$ is uniform and independent of $t$, the transcript carries no information beyond $y$.
- It does not cover a verifier that computes $c$ from $t$, because the simulator fixes $c$ first. For small challenge spaces there is a repair: guess $c$, compute $t$, run the verifier, and start over if its challenge differs from the guess. That takes 11 attempts on average here. With $q$ near $2^{256}$ it is hopeless, and no efficient simulator is known for Schnorr's protocol against such verifiers.
- This gap is not a technicality. A "verifier" that computes $c$ as a hash of $t$ is the construction of the next section, and its transcripts do convince third parties. That is what a signature is.
- It says nothing about whether $x$ can be computed from $y$. Here it can.

## Non-interactive version: Fiat–Shamir

Fiat and Shamir replaced the verifier by a hash function. The prover computes the challenge itself,

$$c = H(p, q, g, y, t, m) \bmod q,$$

where $m$ is a message, and the pair $(t, s)$ becomes a signature on $m$. A verifier recomputes $c$ from $t$ and $m$ and checks $g^s \equiv t \cdot y^c \pmod p$. The standard security argument models $H$ as a random function. The script uses SHA-256 over the fields joined with `|`, reduced mod 11, as a toy stand-in.

Signing the message "message one" with $r = 4$ gives $t = 16$, $c = 10$ and $s = (4 + 10 \cdot 7) \bmod 11 = 8$.

The hash must cover both the commitment $t$ and the public key $y$. Hashing only the message is the classic mistake, and each omission breaks something different.

**Without $t$.** If $c = H(p, q, g, y, m)$, the challenge is known before any commitment exists, and the simulator becomes a forger. For the message "message never signed" the script gets $c = 10$, chooses $s = 3$, and sets $t = g^3 \cdot y^{-10} \bmod 23 = 12$. The triple $(12, 10, 3)$ passes verification under the real public key 13. Nobody used $x$.

**Without $y$.** If $c = H(p, q, g, t, m)$, the commitment can be fixed before the key. The script fixes $t = 12$ and the message "proof of possession", gets $c = 2$, chooses $s = 5$, and only then solves for a key:

$$y' = \left(g^s \cdot t^{-1}\right)^{c^{-1} \bmod q} \bmod p = 8.$$

The proof verifies under $y' = 8$. Since $\log_g y' = (s - \log_g t) \cdot c^{-1} \bmod q$, its maker knows the secret only if it knows $\log_g t$. Here $\log_g 12 = 10$ and $\log_g 8 = 3$, but only because everything is computable in this group. In a real group, $t$ can come from hashing into the group, and then nobody knows $\log_g t$. The result is a valid proof of knowledge for a key whose secret its maker does not have, which defeats any use of such proofs to show that a party owns a key.

With only 11 possible challenges, the toy version offers no security even with the correct hash. A forger picks $s$, guesses $c$, sets $t = g^s y^{-c}$, and wins whenever the hash equals the guess: 11 of the 121 possible guesses forge a signature on "message never signed". Computing $x$ from $y$ is simpler still.

## Where it goes wrong: nonce reuse

The extractor in the soundness section was a thought experiment: it needs answers to two challenges for one commitment, which an honest prover never gives. A signer that reuses a nonce gives them, in public.

Two signatures with the same $r$ share the commitment $t$. Different messages give different challenges, and subtracting the two responses removes $r$:

$$s_1 - s_2 \equiv (c_1 - c_2)\,x \pmod q.$$

That is the extractor's input, and anyone who sees both signatures can compute it. With $r = 4$ for both, so $t = 16$:

| Message | Challenge $c$ | Response $s$ |
|---|---|---|
| "message one" | 10 | 8 |
| "message two" | 7 | 9 |

Then $s_1 - s_2 \equiv 10$, $c_1 - c_2 = 3$, $3^{-1} \equiv 4 \pmod{11}$, and $x = 10 \cdot 4 = 40 \equiv 7$. The secret is out.

Exact reuse is not required. Any known relation between two nonces gives one linear equation in one unknown. Suppose a signature on "message three" uses the nonce $r + 1 = 5$. Its commitment is $g^5 = 9$, its challenge is $c' = 8$ and its response is $s' = 6$. Subtracting the first signature gives $s' - s_1 - 1 \equiv (c' - c_1)\,x$. Here $s' - s_1 - 1 \equiv 8$, $c' - c_1 \equiv 9$, $9^{-1} \equiv 5$, and $x = 8 \cdot 5 = 40 \equiv 7$ again. Nonces that are merely biased, or that leak a few bits each across many signatures, also allow key recovery with lattice methods.[^5]

Intuition says a random number used twice is still random. But $r$ masks $c x$ the way a one-time pad masks a message, and once the mask is used twice, the difference of the two responses has no mask left. DSA and ECDSA share the weakness. Sony signed PlayStation 3 software with ECDSA using the same nonce every time, and in December 2010 the group fail0verflow showed that this exposed the signing key.

The toy group adds one quirk. Two hashed challenges coincide with probability $1/11$ here. If $c_1 = c_2$, then $s_1 = s_2$ and the extractor has nothing to divide by. With a challenge space near $2^{256}$ this case does not occur in practice.

The usual defense is to derive the nonce from the secret key and the message, so that different messages get different nonces even when the random number generator fails. BIP 340 does this and mixes in auxiliary random data as well.

## From here to real systems

BIP 340 specifies Schnorr signatures over secp256k1, the elliptic curve Bitcoin uses. It took effect with the Taproot soft fork in November 2021. The group is written additively there, but the structure is the one above: a nonce $k$, a commitment $R = kG$, a challenge $e = H(R \,\|\, P \,\|\, m) \bmod n$ that covers both the commitment $R$ and the public key $P$, and a response $s = (k + e d) \bmod n$ for the secret key $d$. The challenge hash is the one the Fiat–Shamir section asked for, and the nonce derivation is the one the nonce-reuse section asked for.

The toy group is trivially breakable. Its order $q = 11$ is a 4-bit number, and the secret falls to a search over 11 exponents. The order $n$ of the secp256k1 group is a 256-bit prime. The best known generic algorithms for discrete logarithms need on the order of $\sqrt{n}$ group operations, about $2^{128}$. Every algebraic step in this post works unchanged in such a group. Only the brute-force shortcuts disappear.

zk-SNARKs and zk-STARKs are a different and far more general technology. Schnorr's protocol proves knowledge of one discrete logarithm. SNARKs and STARKs prove knowledge of an input that makes an arbitrary computation accept, with proofs far smaller than the computation and fast verification, and they rest on much heavier machinery. They are not covered here. The vocabulary carries over: completeness, soundness, zero knowledge, simulators, and Fiat–Shamir for removing interaction.

## Checking it by machine

The file `tests/articles/schnorr_zk.py` recomputes every number in this post. It uses only the Python standard library, draws no random numbers, makes no network access, and prints each quoted value tagged with its section. Because the group is tiny, it replaces probability arguments by enumeration: every probability above is a ratio of two counts.

It asserts completeness for all 121 pairs $(r, c)$; the soundness counts; the extractor on all 1,210 cases; equality of the real and simulated distributions; the leak without reduction mod $q$; both Fiat–Shamir forgeries; and key recovery from reused and related nonces. The central check is five lines:

```python
real = Counter((pow(G, r, P), c, respond(r, c)) for r in range(Q) for c in range(Q))
sim = Counter(simulate(c, s) for c in range(Q) for s in range(Q))
assert real == sim
assert set(real) == set(accepting)
assert set(real.values()) == {1}
```

A `Counter` is a multiset, so the first assert states that both procedures produce every transcript equally often. To run it:

```bash
python3 tests/articles/schnorr_zk.py
```

I ran it before publishing. It prints every number quoted here and ends with "all asserts passed".

## Further reading

- Shafi Goldwasser, Silvio Micali and Charles Rackoff. "The knowledge complexity of interactive proof-systems." Proceedings of the 17th Annual ACM Symposium on Theory of Computing (STOC), 1985.
- Amos Fiat and Adi Shamir. "How to prove yourself: practical solutions to identification and signature problems." Advances in Cryptology – CRYPTO '86, Lecture Notes in Computer Science 263, Springer, 1987.
- Jean-Jacques Quisquater, Louis C. Guillou and Thomas A. Berson, with members of the Quisquater and Guillou families. "How to explain zero-knowledge protocols to your children." Advances in Cryptology – CRYPTO '89, Lecture Notes in Computer Science 435, Springer, 1990.
- Claus-Peter Schnorr. "Efficient signature generation by smart cards." Journal of Cryptology 4(3), 1991.
- Pieter Wuille, Jonas Nick and Tim Ruffing. "Schnorr Signatures for secp256k1." Bitcoin Improvement Proposal 340, 2020.

[^1]: Quisquater, Guillou and Berson tell it as a story about Ali Baba, with a wall between the passages that opens to magic words. See Further reading.

[^2]: These 11 elements are exactly the non-zero squares mod 23. The script checks this as well.

[^3]: In Schnorr's notation the public key is $v = \alpha^{-s}$, the response is $y = r + s e \bmod q$, and the verifier checks $x = \alpha^{y} v^{e}$.

[^4]: The cave paper makes the same point with a film of the cave in which the failed attempts have been cut. The guess-and-rewind simulator described below is that edited film.

[^5]: The underlying algebraic problem is known as the hidden number problem.
