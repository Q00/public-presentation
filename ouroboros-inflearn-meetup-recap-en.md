# Ouroboros x Inflearn Meetup Recap

Yesterday we ran the Ouroboros meetup with Inflearn. It turned into a genuinely good session, and a lot of people who signed up showed up despite the heat. Thank you.

We surveyed the 70 attendees and pulled five questions out of a word cloud, which I hadn't used in years. I answered them at the meetup, and I'm writing the answers down here.

**1. How are you all using harnesses?**

A harness is going to become the sandbox that provides the agent's environment. When a new model like Opus 5 comes out, your existing prompts and workflows stop working properly. You need to trim the capability surface so the agent understands its environment, and then let the agent's nondeterminism play out all the way inside the sandbox the harness gives it.

**2. How much do you trust it with? (verification and eval loops)**

Loop engineering means you stop typing prompts. The agent keeps running the loop inside the sandbox and improves itself.

Something I say a lot these days: you can't improve what you don't measure. We now need a harness that uses a smart model to run the loop and pushes it to the level we want. To do that, the harness has to record which tool calls the agent made and what reasoning it did. We verify and improve by reading those records.

**3. The quality vs. token trade-off**

A lot of companies and researchers are working out how to use everything from local LLMs to frontier models efficiently. People call it tokenomics.

In 2017 I lived through the move from on-prem to cloud. Server engineers back then felt some despair as cloud replaced a lot of what they did, and then at some point they started studying FinOps and chasing frugality in the cloud. This feels very similar to me. If AI takes over coding, what do we do? I think it leads to FinOps, same as before.

**4. If models keep getting better, will harnesses get thrown away?**

Research benchmarks now combine model and harness. The harness and the model can't be separated anymore. The H in RLHF is turning into harness, because models are learning the harness's tools, inputs, and outputs. Claude Code and Codex are absorbing other harnesses in the bitter-lesson sense, and foundation models are growing by learning their own harness.

Harnesses will never be thrown away. Our job isn't to compete with Claude Code and Codex. It's to build harnesses that verify coding agents and check their efficiency.

**5. How Ouroboros started**

Ouroboros is growing by answering those four questions. It passed 5k stars in six months. Contributions have gone up lately, I think because people agree with this direction, and a project that was hard to carry alone is now something we build together. It started from the philosophies of Socrates and Herbert Simon, and it's drawing a clearer and clearer vector.

I want to build a project that starts as open source and makes a real impact on the world, together.

P.S. Jaepyo had the bright idea of the Ouroboros heart. From now on, at Ouroboros meetups we're making the cute Ouroboros shape with our hands for photos. Haha.

So many questions came in during Q&A that I couldn't answer all of them. I'm going to work through them one at a time. Follow along and you'll see what was asked, and we can think through them together and share good AI insight. 🙇‍♂️
