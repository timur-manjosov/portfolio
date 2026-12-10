---
title: "Subset Sum: NP-complete and still often easy"
description: "Subset Sum is NP-complete, and yet a table solves instances with a thousand numbers instantly. Why that is no contradiction, shown by experiments."
date: 2026-11-13
topic: computer-science
draft: false
status: draft-review
---

Given are integers $a_1, \dots, a_n$ and a target $T$. Is there a selection
of the numbers whose sum is exactly $T$? That is Subset Sum, one of the 21
problems whose NP-completeness Richard Karp showed in 1972. An algorithm that
solves every instance in polynomial time would prove $P = NP$.

At the same time, every textbook on algorithms contains a method that solves
Subset Sum with a table. It answers the question for a thousand random
numbers in seconds. Both are true, and the apparent contradiction shows very
precisely what NP-completeness says and what it does not. The numbers in this
post come from a Python script with fixed random seeds. It is in the
repository of this site (sources at the end).

## The problem and its relatives

Partition is the special case in which $T$ is half the total sum: can the
numbers be split into two groups with equal sums? Partition is on Karp's
list too, as is Knapsack, whose decision version in Karp's formulation is
exactly Subset Sum.

NP-complete means two things. A solution can be checked quickly: whoever
presents a subset whose sum is $T$ convinces everyone with $n$ additions. And
every other problem in NP can be reduced to Subset Sum in polynomial time. A
fast method for Subset Sum would therefore be a fast method for everything in
NP. Nobody knows one, and most expect that there is none.

Trying everything is simple and hopeless: $n$ numbers have $2^n$ subsets.
With 60 numbers that is more than $10^{18}$.

## A table solves it anyway

The method from the textbooks goes back to Bellman's dynamic programming. You
record which sums can be reached with the first $i$ numbers. A sum $s$ can be
reached with the first $i$ numbers if it could already be reached with the
first $i - 1$ numbers, or if $s - a_i$ could:

$$
R_i(s) = R_{i-1}(s) \lor R_{i-1}(s - a_i).
$$

At the start, without any number, only the sum 0 is reachable: $R_0(s)$ is
true exactly for $s = 0$.

For $a = (3, 34, 4, 12, 5, 2)$ and $T = 9$ the set of reachable sums up to 9
grows like this:

| after | reachable sums $\le 9$ |
|---|---|
| — | 0 |
| 3 | 0, 3 |
| 34 | 0, 3 |
| 4 | 0, 3, 4, 7 |
| 12 | 0, 3, 4, 7 |
| 5 | 0, 3, 4, 5, 7, 8, 9 |
| 2 | 0, 2, 3, 4, 5, 6, 7, 8, 9 |

After the number 5, 9 is reachable, and the answer is yes. The solutions are
$4 + 5$ and $3 + 4 + 2$. The 34 and the 12 play no role for sums up to 9.

The table has $n \cdot (T + 1)$ entries, each costs constant time, so the
method runs in $O(nT)$. In Python it can be written even more compactly. A
big integer serves as a bit field, bit $s$ stands for "sum $s$ reachable",
and adding a number is a shift followed by an or:

```python
def subset_sums(items: list[int]) -> int:
    reach = 1                      # only the empty sum 0
    for a in items:
        reach |= reach << a        # old sums, and old sums + a
    return reach

r = subset_sums([3, 34, 4, 12, 5, 2])
print((r >> 9) & 1)                # 1: 9 is reachable
```

The six numbers have 64 subsets, but only 48 distinct sums between 0 and 60.
Many subsets hit the same sum, and that is exactly what the table exploits:
it counts sums, not subsets.

## Why O(nT) is not polynomial

In complexity theory, polynomial means: polynomial in the length of the
input, measured in bits. A number with the value $T$ needs only about
$\log_2 T$ bits. An instance of $n$ numbers with $b$ bits each is therefore
about $n \cdot b$ bits long, but the target can be as large as
$n \cdot 2^b$. Measured against the input length, $O(nT)$ grows
exponentially in $b$.

A hundred numbers of 64 bits each are an input of about 6400 bits, smaller
than this paragraph. The table for it would have up to
$100 \cdot 100 \cdot 2^{64}$ entries.

Such a method is called pseudo-polynomial: polynomial in the numeric value,
not in the length of its representation. If the numbers were written in
unary, that is the number $k$ as $k$ strokes, $O(nT)$ would be polynomial in
the then much longer input. Garey and Johnson therefore distinguish weakly
and strongly NP-complete problems. Strongly NP-complete ones stay hard even
when all numbers in the input are polynomially small (unless $P = NP$).
Subset Sum and Partition are only weakly NP-complete: their hardness lies
entirely in large numbers.

## Experiment 1: small numbers

1000 random numbers of 16 bits, that is values below 65,536, have the sum
33,585,543 together. The bit field from the code above then contains
33,582,956 reachable sums. Only 2588 values between 0 and the total sum are
not reachable, and they all lie at the edges. The smallest of the numbers is
15, so 1 to 14 are certainly missing, and the largest unreachable sum in the
lower half is 2268. At the upper end it looks like a mirror image, because if
$s$ is reachable, then so is the total sum minus $s$, via the remaining
numbers.

For almost every target the answer is therefore yes, and the table delivers
it in a single pass. The bit field has around 33 million bits, a little over
4 MB. In the sense of complexity theory the instance is huge ($2^{1000}$
subsets) and in practice trivial.

## Experiment 2: large numbers

The same question with 40 random numbers of 40 bits each, the target the sum
of 20 randomly chosen ones among them. The target has 44 bits, a table would
need around $40 \cdot 2^{44} \approx 7 \cdot 10^{14}$ entries. That is no
longer feasible.

Here a different idea helps, which goes back to Horowitz and Sahni (1974):
you split the numbers into two halves of 20 each, enumerate all $2^{20}$
partial sums for each half, sort one of the two lists and search, for each
sum $s$ of the other half, whether $T - s$ occurs in it.

```python
from bisect import bisect_left

def meet_in_the_middle(items: list[int], target: int) -> bool:
    def sums(part):
        out = [0]
        for a in part:
            out += [s + a for s in out]
        return out

    half = len(items) // 2
    right = sorted(sums(items[half:]))
    for s in sums(items[:half]):
        j = bisect_left(right, target - s)
        if j < len(right) and right[j] == target - s:
            return True
    return False
```

Instead of $2^{40} \approx 1.1 \cdot 10^{12}$ subsets that is around two
million partial sums. The method finds the solution of the experiment in a
few seconds. It remains exponential, though, only with half the exponent,
$O(2^{n/2})$ time and memory. With 80 numbers of this kind, each half would
already have to enumerate $2^{40}$ sums.

## The transition between easy and hard

Between the two experiments lies a sharp transition, best seen with
Partition. For $n = 20$ numbers of $b$ bits each, 200 random instances with
an even total sum each, the script counts how many have a perfect split and
how many there typically are:

| bits *b* | solvable (of 200) | perfect splits (median) |
|---|---|---|
| 4 | 200 | 10,067 |
| 8 | 200 | 630 |
| 12 | 200 | 39 |
| 14 | 200 | 10 |
| 16 | 184 | 2 |
| 18 | 98 | 1 |
| 20 | 36 | 1 |
| 22 | 10 | 1 |
| 24 | 3 | 1 |
| 28 | 0 | – |

The median is taken over the solvable instances. At 28 bits there were
none.

With small numbers there are exponentially many perfect splits, and every
reasonable search method quickly stumbles on one. With large numbers there
typically are none, and to prove that, a method essentially has to rule out
all possibilities. In between, the behaviour tips within a few bits.

Stephan Mertens computed this transition with methods from statistical
physics. The critical number of bits per number is, for $n$ numbers,

$$
B_c = n - \frac{\log_2 n}{2} - \frac{1}{2}\log_2 \frac{\pi}{6} .
$$

For $n = 20$ that gives $B_c \approx 18.3$. In the experiment, almost exactly
half of the instances are solvable at 18 bits (98 of 200). Roughly speaking:
Subset Sum and Partition are hard when the numbers have about as many bits
as there are numbers. If they have considerably fewer, there are too many
solutions; if they have considerably more, the answer is almost always no.
Brian Hayes' column about this transition is titled "The Easiest Hard
Problem", and Mertens adopted the title for his review article.

## Where intuition misleads

**"NP-complete means: hard in practice."** NP-completeness is a statement
about the worst case. It says that among all instances there are hard ones
(if $P \neq NP$), not that a concrete or a random instance is hard. For
Subset Sum, the great majority of the instances one meets in everyday life
are easy.

**"$O(nT)$ is a polynomial, though."** In $n$ and $T$ it is, but not in the
input length. Whoever measures running time in the size of the numbers
instead of in the number of their bits has silently switched to a unary
encoding.

**"An encryption scheme based on an NP-complete problem is secure."** The
knapsack scheme of Merkle and Hellman (1978) was based on Subset Sum. Shamir
showed in 1982 that the basic version can be broken in polynomial time.
Lagarias and Odlyzko showed in general in 1985 that Subset Sum instances
with low density $d = n / \log_2 \max a_i$ can be solved with lattice basis
reduction: assuming an oracle for shortest lattice vectors, almost all with
$d < 0.6463$, and with a later improvement by Coster and others almost all
with $d < 0.9408$. For security, what counts is not how hard the problem is
in the worst case, but how hard the instances are that the scheme actually
produces. The 40-bit instance from experiment 2, incidentally, has density
1.0 and so lies above both bounds.

**"Faster algorithms refute NP-completeness."** In 2017 Bringmann gave a
randomised algorithm that runs, up to logarithmic factors, in time
$O(n + T)$, that is almost linear in $T$ instead of $O(nT)$. That is a big
step forward for practice, but changes nothing about the theory. The running
time still depends linearly on the numeric value, and so exponentially on
its bit length.

## What follows

Whoever faces a problem considered NP-complete should first ask which
instances actually occur. If the numbers are small, the table solves the
problem. If $n$ is small, meet in the middle solves it. If the instances lie
far from the critical region, simple heuristics quickly find a solution or
the answer is almost certainly no. It only becomes hard where these ways out
fail together: many numbers that have about as many bits as there are
numbers.

## Further reading

- Richard M. Karp: Reducibility Among Combinatorial Problems. In R. E. Miller,
  J. W. Thatcher (eds.): *Complexity of Computer Computations*, Plenum Press
  1972, pp. 85–103. The list of 21 problems with Knapsack and Partition.
- Michael R. Garey, David S. Johnson: *Computers and Intractability: A Guide
  to the Theory of NP-Completeness*, W. H. Freeman 1979. Section 4.2
  (number problems, strong NP-completeness, pseudo-polynomial algorithms).
- Thomas H. Cormen, Charles E. Leiserson, Ronald L. Rivest, Clifford Stein:
  *Introduction to Algorithms*, 3rd edition, MIT Press 2009. Section 34.5.5
  (NP-completeness of Subset Sum) and 35.5 (approximation).
- Ellis Horowitz, Sartaj Sahni: [Computing Partitions with Applications to the Knapsack Problem](https://doi.org/10.1145/321812.321823),
  Journal of the ACM 21(2), 1974, pp. 277–292.
- Stephan Mertens: [Phase Transition in the Number Partitioning Problem](https://arxiv.org/abs/cond-mat/9807077),
  Physical Review Letters 81, 1998, and [The Easiest Hard Problem: Number Partitioning](https://arxiv.org/abs/cond-mat/0310317),
  2003, equation (12) (solved there for $N_c$, for a fixed number of bits $B$).
- Brian Hayes: The Easiest Hard Problem. American Scientist 90(2), 2002,
  pp. 113–117.
- J. C. Lagarias, A. M. Odlyzko: [Solving Low-Density Subset Sum Problems](https://doi.org/10.1145/2455.2461),
  Journal of the ACM 32(1), 1985. Matthijs J. Coster, Antoine Joux, Brian A.
  LaMacchia, Andrew M. Odlyzko, Claus-Peter Schnorr, Jacques Stern:
  [Improved low-density subset sum algorithms](https://doi.org/10.1007/BF01201999),
  Computational Complexity 2(2), 1992, pp. 111–128.
- Karl Bringmann: [A Near-Linear Pseudopolynomial Time Algorithm for Subset Sum](https://arxiv.org/abs/1610.04712),
  SODA 2017.
- All numbers in this post are produced by `tests/articles/subset_sum.py` in
  the [repository of this site](https://github.com/timur-manjosov/portfolio).
