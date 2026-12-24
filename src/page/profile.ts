import type { PlaceId } from "../simulation/inlet/places";

export const profile = {
  bio: {
    beforeLink: "I’m a staff software engineer at ",
    link: { label: "Writer", url: "https://writer.com/" },
    afterLink:
      ". I grew up in the northeast and spent about 4 years living in Boston. These days I live in California with my wife Taylor.",
  },
  // Separate paragraphs with a blank line. Plain text, never HTML.
  aboutMe: `I care about building great software that provides value, and I think AI has the potential to vastly improve the quality of the software we create and the speed at which we deliver it.

I graduated from Penn State in 2019 with a degree in aerospace engineering and spent a few years writing software for a radar system. I’m a huge airplane nerd and love the outdoors, which may partially explain the theme of this site.

I began building AI-powered software early in 2023 through a side project called GhostHost. It was a chatbot embedded in a site via an iframe, and it used a vector database to search a business’s information, documentation, hours, etc. Customers could interact with the chatbot, learn about the business, and even make reservations through an integration with OpenTable. It was still early days for using LLMs in customer service. During development, the model that powered the service was gpt-3.5 turbo, which had a context window of only 4,096 tokens! Some of the techniques that helped with that context window are still used today, though the amount of information a model can read at once has obviously grown quite a bit.

Today I work on the core agent team at Writer, where I focus on the harness that powers Writer Agent and other parts that make it useful to our customers. That includes many of our built-in tools, agent memory, and a number of the Writer-managed skills, like PowerPoint presentation generation.

On my own time, I’ve built a couple of iOS apps. The most recent one is a deduction game called Alibi Shift. I love hiking here in California and traveling with Taylor. Our last two big trips were to Japan and Tanzania!`,
  personalNotes: `I love hiking, riding my bike, and exploring both where I live and where I don’t. I love to travel and experience different cultures and ways of living. I also love technology and finding new gadgets to play around with.

I’m easily fascinated.

I’m also a huge airplane nerd, which may at least partially explain the theme of this site!`,
  links: [
    { label: "GitHub", url: "https://github.com/chris-nickerson" },
    {
      label: "LinkedIn",
      url: "https://www.linkedin.com/in/christopherjnickerson",
    },
    {
      label: "View source",
      url: "https://github.com/chris-nickerson/homepage",
    },
  ],
};

/** What the page calls each place, and says of it. */
export const placeContent: Record<
  PlaceId,
  {
    name: string;
    /** What its story is called. */
    story: string;
    /** The directory’s line about the story. */
    summary: string;
    /** What the visitor reads on arrival. */
    copy: string;
    action: string;
  }
> = {
  memory: {
    name: "The field station",
    story: "A little about me",
    summary: "Where I’m from and how I got into AI.",
    copy: "I grew up in the northeast, studied aerospace, and now work on AI agents.",
    action: "Read about me",
  },
  workshop: {
    name: "The workshop",
    story: "A few things I’ve built",
    summary: "Writer Agent, iOS apps and side projects.",
    copy: "Some of what I’ve built at Writer and on my own time.",
    action: "Explore my work",
  },
  dock: {
    name: "The quiet dock",
    story: "Away from the keyboard",
    summary: "Hiking, travel and airplanes.",
    copy: "A bit about my hobbies and some trips Taylor and I have taken.",
    action: "Read more",
  },
};
