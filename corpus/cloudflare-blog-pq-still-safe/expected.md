Research

AICryptographyPost-QuantumResearch

December 1, 2026

# Post-quantum cryptography is still safe

![JP Aumasson](/_image?href=https%3A%2F%2Fblog.cloudflare.com%2F_emdash%2Fapi%2Fmedia%2Ffile%2F01M8QHZ1S9AX4A8FRG0N86PCP9.01M8QHZ20N06CKEKCV6PA2CS6E.png&w=64&h=64&f=webp&fit=cover&position=center)![Mari Galicer](/_image?href=https%3A%2F%2Fblog.cloudflare.com%2F_emdash%2Fapi%2Fmedia%2Ffile%2F01KW481GPW34N2TYBX476WQC8S.png&w=64&h=64&f=webp&fit=cover&position=center)![Christopher Patton](/_image?href=https%3A%2F%2Fblog.cloudflare.com%2F_emdash%2Fapi%2Fmedia%2Ffile%2F01KW471WT491ZC11M0S5HA34X3.jpg&w=64&h=64&f=webp&fit=cover&position=center)![Bas Westerbaan](/_image?href=https%3A%2F%2Fblog.cloudflare.com%2F_emdash%2Fapi%2Fmedia%2Ffile%2F01KW46N3BWJ6WS6790KRRJ4RWD.png&w=64&h=64&f=webp&fit=cover&position=center)

JP Aumasson, Mari Galicer, Christopher Patton, and Bas Westerbaan

5 minute read

This post is also available in Deutsch, Español, Français, Italiano, 日本語, 한국어, 繁體中文, 简体中文, and Nederlands.

![](/_image?href=https%3A%2F%2Fblog.cloudflare.com%2F_emdash%2Fapi%2Fmedia%2Ffile%2F01M8QJ2BNEMDMP808PM28XP20T.01M8QJ2BY9QBVTW97FQN9CP9NG.webp&w=2400&h=1350&f=webp&fit=cover&position=center)![](data:image/bmp;base64,Qk32BAAAAAAAADYAAAAoAAAACAAAAAgAAAABABgAAAAAAMAAAAATCwAAEwsAAAAAAAAAAAAALgAhMQAuNxBDPidRQyxVQiVPOwxAMQAsMQAhNAE9OyxiQz96SkSCSj15QytgOAY8MwAgNxtIPzt3SU6WUFSgUU2WSjt3Ph9INQAgOCFLQUB+S1OeU1mqVFKfTUB+QSRMNgAfORhGQTh0S0uSUlGdU0qTTDl1QB5HNgAfOAA5PiRbRzZyTjt6TzVxRyVbOwU6NgAeNwAnPAA1Qw4+SRVBSQ08QgAzNgApNQAeNwAcOwATQQAARwAARwAAPwAKNAAe)

*Dec. 3, 2026: Based on our own risk analysis and the NSA’s joint statement, we have accelerated our timeline to be fully post-quantum from 2029 to 2027. The results we discuss below are still accurate.*

On November 30, Anthropic published four math papers about lattice-based cryptography, along with their Lean formalization. The main paper uncovers new strategies that may help tackle the lattice-based math problems that underpin widely used post-quantum cryptography algorithms, ML-DSA and ML-KEM. This research is purely theoretical, and does not impact the security of deployed cryptosystems. Your encrypted data and Internet connections are still safe, and so is your infrastructure protected by Cloudflare.

We remain committed to swiftly upgrading the Internet to post-quantum cryptography: we began our migration in 2019, enabled post-quantum encryption for all websites and APIs in 2022, and as of the date of this post, 73% of human traffic to Cloudflare is post-quantum encrypted.

Anthropic’s research comes amidst a flurry of rumors around the reliability of virtually all cryptography we depend on, from RSA to elliptic curve cryptography to lattices. However, nothing indicates a practical threat. Anthropic's cryptanalysis work is part of a longstanding tradition of research that strengthens confidence in cryptographic systems.

AI-assisted research accelerates the rate at which we find attacks. New, AI-assisted methods in cryptographic research, when paired with responsible disclosure, help the industry find and address potential risks faster than malicious actors.

In today’s post, we’ll dig into what we know so far about the results and explain why we remain confident that the core mathematical techniques behind lattice-based, post-quantum cryptography standards remain robust. 

## Copy linkThe main result: theoretical quantum solvers of lattice problems 

Anthropic's research describes quantum algorithms for solving problems behind the ML-KEM encryption and ML-DSA signature scheme’s security, namely Module-LWE (learning with errors) and Module-SIS (short integer solutions). These are computational problems over math structures called lattices, which you can learn more about in our beginner’s guide. An efficient solver for Module-LWE or Module-SIS would undermine ML-DSA’s security, while ML-KEM only relies on Module-LWE.

Anthropic’s research tackles the core lattice problems that mathematicians and cryptographers have been studying for decades. But there are two things that make these quantum attacks impractical, and of little relevance from a risk perspective.

First, the **hardware** does not exist. The algorithms require a quantum computer of humongous size, with at least billions of logical quantum bits (qubits) for a straightforward implementation. In comparison, today’s quantum computers have of the order of thousands of qubits, and a 10× to 100× scaling is necessary to break classical cryptography. Which means quantum computers are far more likely to break elliptic curves and RSA before lattices.

Second, the computational **runtime** is difficult to fathom. Although it appears somewhat efficient from a theoretical angle, the actual speed-up only materializes at a very large scale, or asymptotically, and is impractical for realistic instances. This is known as a *galactic algorithm*. In the present case, executing the algorithm on parameters deployed in practice would require more resources than are available in our galaxy. It isn’t even really quasi-polynomial, but exponential, when scaling up the security level of ML-KEM and ML-DSA.

Specifically, attacking ML-DSA or ML-KEM using the new attack would be orders of magnitude slower than with the best known classical (non-quantum) attacks. Based on the paper’s estimates, the actual complexity to attack ML-DSA would be of the order of 2*x*, for values of *x* greater than a thousand, whereas the target security level is 2128 for the smaller ML-DSA instance. 

From a broader perspective, the results of this paper are exciting for their novel mathematical techniques, which apply techniques from different fields in a new context. It could mark the start of a wave of AI-assisted research into applying quantum algorithms towards lattice problems, and may eventually drive implementation-level optimizations similar to the semi-autonomous advances on discrete logarithm circuits (the hard problem underlying elliptic curve cryptography).

## Copy linkUnderstanding the impact of AI on cryptography

One way to think of modern AI systems is as aggregators of human knowledge. From Navier-Stokes to the Riemann Hypothesis, what we have seen AI do best is connect dots between different research communities. No human can read every math or cryptography paper, but AI can; and this will allow us to uncover ideas we didn't know were there.

AI-assisted research will push the state of the art in cryptanalysis, improving known attacks and discovering new ones. Over time, more research reinforces the confidence in our  cryptosystems. But unlike in software security, the adage “it will get worse before it gets better” may not apply.

We believe there *are* computationally hard problems that we can rely on to build cryptography out of reach by any attacker, quantum or not. In particular, Anthropic's results don't indicate a fundamental flaw in ML-KEM or ML-DSA. AI-assisted cryptanalysis may shave off a bit of security, but standards are deliberately chosen with security margins to withstand the test of time and improved attacks. If a cryptosystem is fundamentally secure, no AI or quantum computer will ever break it.

AI doesn’t change whether a cryptographic system is secure. It changes how quickly we understand its exact security level, against classical and quantum attacks. 

Discuss Online

## Related tags

AICryptographyPost-QuantumResearch

Follow on Social Media

-   ![Cloudflare](/images/placeholder__cloudflare.png)Cloudflare

-   ![JP Aumasson](/_image?href=https%3A%2F%2Fblog.cloudflare.com%2F_emdash%2Fapi%2Fmedia%2Ffile%2F01M8QHZ1S9AX4A8FRG0N86PCP9.01M8QHZ20N06CKEKCV6PA2CS6E.png&w=64&h=64&f=webp&fit=cover&position=center)JP Aumasson

-   ![Mari Galicer](/_image?href=https%3A%2F%2Fblog.cloudflare.com%2F_emdash%2Fapi%2Fmedia%2Ffile%2F01KW481GPW34N2TYBX476WQC8S.png&w=64&h=64&f=webp&fit=cover&position=center)Mari Galicer

-   ![Bas Westerbaan](/_image?href=https%3A%2F%2Fblog.cloudflare.com%2F_emdash%2Fapi%2Fmedia%2Ffile%2F01KW46N3BWJ6WS6790KRRJ4RWD.png&w=64&h=64&f=webp&fit=cover&position=center)Bas Westerbaan

## Subscribe to receive notifications of new posts

December 3, 2026

### Project Quantum Leap: Cloudflare will be fully post-quantum in 2027

![JP Aumasson](/_image?href=https%3A%2F%2Fblog.cloudflare.com%2F_emdash%2Fapi%2Fmedia%2Ffile%2F01M8QHZ1S9AX4A8FRG0N86PCP9.01M8QHZ20N06CKEKCV6PA2CS6E.png&w=64&h=64&f=webp&fit=cover&position=center)![Mari Galicer](/_image?href=https%3A%2F%2Fblog.cloudflare.com%2F_emdash%2Fapi%2Fmedia%2Ffile%2F01KW481GPW34N2TYBX476WQC8S.png&w=64&h=64&f=webp&fit=cover&position=center)![Sharon Goldberg](/_image?href=https%3A%2F%2Fblog.cloudflare.com%2F_emdash%2Fapi%2Fmedia%2Ffile%2F01KW488S3YN4RV24QXC7PM57EC.png&w=64&h=64&f=webp&fit=cover&position=center)![John Graham-Cumming](/_image?href=https%3A%2F%2Fblog.cloudflare.com%2F_emdash%2Fapi%2Fmedia%2Ffile%2F01KW47SEV81RPKWD16DDB0V03K.jpg&w=64&h=64&f=webp&fit=cover&position=center)

JP Aumasson, Mari Galicer, Sharon Goldberg, and John Graham-Cumming

December 2, 2026

### Varlock is joining Cloudflare

![Theo Ephraim](/_image?href=https%3A%2F%2Fblog.cloudflare.com%2F_emdash%2Fapi%2Fmedia%2Ffile%2F01M8SMFRMAQEJS9ABM9X89GGXY.01M8SMFRXQXV23HD8S0CABBHAK.jpeg&w=64&h=64&f=webp&fit=cover&position=center)![Brendan Irvine-Broque](/_image?href=https%3A%2F%2Fblog.cloudflare.com%2F_emdash%2Fapi%2Fmedia%2Ffile%2F01KW49H9641F9RZN2BA8BPX7HK.JPG&w=64&h=64&f=webp&fit=cover&position=center)

Theo Ephraim and Brendan Irvine-Broque

November 25, 2026

### Introducing Search for Agents

![Celso Martinho](/_image?href=https%3A%2F%2Fblog.cloudflare.com%2F_emdash%2Fapi%2Fmedia%2Ffile%2F01KW45K1GG0634XMEFX9CSSGM2.png&w=64&h=64&f=webp&fit=cover&position=center)![Gabriel Massadas](/_image?href=https%3A%2F%2Fblog.cloudflare.com%2F_emdash%2Fapi%2Fmedia%2Ffile%2F01KW48ZJT71CZ6R57ZBVBWK0TT.jpeg&w=64&h=64&f=webp&fit=cover&position=center)![Nelson Duarte](/_image?href=https%3A%2F%2Fblog.cloudflare.com%2F_emdash%2Fapi%2Fmedia%2Ffile%2F01KW49P72CGQX08FQC903Q0E4F.jpg&w=64&h=64&f=webp&fit=cover&position=center)

Celso Martinho, Gabriel Massadas, and Nelson Duarte
