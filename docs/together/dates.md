# Date night

Start with a total budget for both of you, including zero for a free night. Add a favorite by name, choose restaurant, activity, at home or movie, then enter its estimated cost and duration. Mark outdoor plans so Hearth can move them away from poor weather. The built-in ideas and prices are suggestions. Hearth does not look up nearby businesses or make reservations.

The optional starting budget goes in your private Together file. Changing it in Hearth saves a shared preference that takes precedence.

```json
{
  "dates": { "budget": 60 }
}
```

## How to pick a night

- Hearth checks the next seven evenings between 5 and 11 in the house time zone. It offers the first open half-hour start that fits each idea each evening. A timed event occupies its interval and an all-day event blocks its day. Saved dates count as busy too.
- An idea must fit the budget. The first suggestions prioritize earlier days, variety and personal favorites. Equal choices rotate daily. Past dates are trimmed to the previous 30 days each time you make a plan.
- The shared and work calendars use the same local copies shown in Calendar. Only connected calendars and locally added events can inform the suggestions. Check your other calendars if a feed is offline. Hearth skips demo events and never copies event titles into the date book.
- For forecasts, set `BURROW_WEATHER_ENTITY` with your Home Assistant connection. Rain, snow, storms, wind and fog steer outdoor plans to another day. Missing weather leaves outdoor plans available with a reminder to check conditions.
- Saving a date checks availability again and adds it to both phones in Together. Use the calendar download to import a copy. Cancelling a date in Hearth leaves external copies unchanged.

Keep backups private. They include saved ideas, prices and plans. An enabled wall can show the next date and a suggestion.
