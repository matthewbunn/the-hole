# Our memories

In Together, open **Our memories** on a signed-in phone. Set the date you got together, save trips and milestones, and write a birthday card for your partner. The counter uses house days in `BURROW_TZ`. It celebrates each hundred days and each anniversary. February 29 rolls to February 28 in other years, just as it does in Calendar.

A birthday comes from the person's family profile. The writer can edit the card ahead of time. The greeting appears to the recipient and on the enabled wall on their birthday, every year until cleared. Birthday dates and ages stay off the card.

Choose **Trip** and a departure date to start a countdown. Add packing items and check them off from either phone. Both phones show who packed each item. The opted-in wall shows trip names, dates and packed counts. After departure the trip stays in your scrapbook.

## Photos

Use your existing read-only Pensieve connection (`BURROW_IMMICH_URL` and `BURROW_IMMICH_KEY` on the server). Search for a place, person or scene from a saved card and pin photos. The first photo is the cover. Pinned Live Photos use the moving half supplied by Immich when the browser can play it. Reduced motion preferences, missing clips and unsupported codecs fall back to the still image.

To show these photos on an enabled wall, add this section to the local Together configuration.

```json
{
  "memories": {
    "wallPhotos": true
  }
}
```

The default keeps these albums on the two signed-in accounts. An enabled wall with photo access can show photos from saved trips and milestones, plus that day's birthday card. Preview requests use Pensieve's visibility checks. The server verifies the original image with Immich before streaming each Live Photo clip.

There is room for 100 trips and milestones, 24 photos per album and 80 packing items per trip. Removing an album leaves the Immich originals untouched. Keep your backups private. They contain dates, greetings, packing lists and Immich photo references. A separate Immich backup preserves the pictures themselves.
